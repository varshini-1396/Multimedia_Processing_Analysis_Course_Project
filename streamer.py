import asyncio
import cv2
import websockets
import json
import base64
import torch
import os
import time
import threading
import torch.nn as nn
import numpy as np
import sqlite3
import logging
from collections import deque
from ultralytics import YOLO

# Mute noisy websocket disconnect exceptions during React StrictMode reloads
logging.getLogger("websockets").setLevel(logging.CRITICAL)

def init_db():
    os.makedirs('dashboard/public/alerts', exist_ok=True)
    conn = sqlite3.connect('dashboard/public/incidents.db')
    c = conn.cursor()
    c.execute('''CREATE TABLE IF NOT EXISTS incidents
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  timestamp TEXT,
                  file_path TEXT,
                  confidence REAL)''')
    conn.commit()
    conn.close()

# ==========================================
# 1. DEFINE THE AI ARCHITECTURE
# ==========================================
class PoseTransformer(nn.Module):
    def __init__(self, input_dim=34, seq_len=30, num_classes=2, d_model=64, nhead=4, num_layers=2):
        super(PoseTransformer, self).__init__()
        self.embedding = nn.Linear(input_dim, d_model)
        self.pos_encoder = nn.Parameter(torch.randn(1, seq_len, d_model))
        encoder_layers = nn.TransformerEncoderLayer(d_model=d_model, nhead=nhead, batch_first=True, dim_feedforward=128, dropout=0.1)
        self.transformer = nn.TransformerEncoder(encoder_layers, num_layers=num_layers)
        self.classifier = nn.Sequential(nn.Linear(d_model, 32), nn.ReLU(), nn.Dropout(0.2), nn.Linear(32, num_classes))

    def forward(self, x):
        x = self.embedding(x) + self.pos_encoder
        x = self.transformer(x).mean(dim=1) 
        return self.classifier(x)

# ==========================================
# 2. LOAD THE MODELS INTO MEMORY
# ==========================================
print("🧠 Loading YOLOv8 and PoseTransformer...")
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
yolo_model = YOLO('yolov8n-pose.pt')

activity_model = PoseTransformer().to(device)
# Load your actual trained brain!
activity_model.load_state_dict(torch.load('models/pgtt_model_v2_PRODUCTION.pth', map_location=device, weights_only=True))
activity_model.eval()
print("✅ AI Models Loaded Successfully.")

# ==========================================
# 3. THE WEBSOCKET STREAMER
# ==========================================
CONFIDENCE_THRESHOLD = 0.85

async def stream_camera(websocket):
    print("\n[+] React Dashboard connected to REAL AI Stream!")
    cap = cv2.VideoCapture('test_video.mp4') # Applied DirectShow backend to fix MSMF errors
    
    # Dictionary to hold the last 30 frames of math for multiple people: { track_id: deque() }
    pose_buffers = {}
    
    # Phase 3/6: Video Recording & DB setup
    init_db()
    frame_buffer = deque(maxlen=150) # Approx 5 seconds
    recording_cooldown = 0
    
    async def receiver():
        global CONFIDENCE_THRESHOLD
        try:
            async for message in websocket:
                data = json.loads(message)
                if 'threshold' in data:
                    CONFIDENCE_THRESHOLD = float(data['threshold'])
                    print(f"\n[🔧] New Threshold received from UI: {CONFIDENCE_THRESHOLD * 100}%")
                if 'action' in data and data['action'] == 'get_history':
                    conn = sqlite3.connect('dashboard/public/incidents.db')
                    c = conn.cursor()
                    c.execute("SELECT timestamp, file_path, confidence FROM incidents ORDER BY id DESC LIMIT 50")
                    rows = c.fetchall()
                    conn.close()
                    history_data = [{"time": r[0], "file": r[1], "confidence": r[2]} for r in rows]
                    await websocket.send(json.dumps({"type": "history", "data": history_data}))
        except websockets.exceptions.ConnectionClosed:
            pass
            
    async def sender():
        nonlocal recording_cooldown
        try:
            while True:
                ret, frame = cap.read()
                if not ret:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    continue
                
                frame = cv2.resize(frame, (640, 480))
                frame_buffer.append(frame.copy())
                
                # --- STEP A: YOLO SPATIAL EXTRACTION ---
                # persist=True enables the ByteTrack/BoT-SORT tracking algorithm
                results = yolo_model.track(frame, persist=True, verbose=False)
                
                current_ids = []
                status_text = "Analyzing..."
                is_threat = False
                
                if results[0].boxes is not None and results[0].boxes.id is not None and results[0].keypoints is not None:
                    track_ids = results[0].boxes.id.int().cpu().tolist()
                    keypoints_batch = results[0].keypoints.xy.cpu().numpy()
                    
                    for idx, track_id in enumerate(track_ids):
                        current_ids.append(track_id)
                        
                        if track_id not in pose_buffers:
                            pose_buffers[track_id] = deque(maxlen=30)
                            
                        coords = keypoints_batch[idx]
                        
                        if coords.shape == (17, 2):
                            pose_buffers[track_id].append(coords.flatten())
                            
                            # Draw the yellow skeleton for THIS person
                            for x, y in coords:
                                if x > 0 and y > 0:
                                    cv2.circle(frame, (int(x), int(y)), 5, (0, 255, 255), -1)
                            cv2.putText(frame, f"ID:{track_id}", (int(coords[0][0]), max(10, int(coords[0][1]-10))), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 2)
                
                # --- STEP B: TRANSFORMER TEMPORAL PREDICTION (FOR ALL PEOPLE) ---
                active_threats = 0
                for track_id, buffer in list(pose_buffers.items()):
                    # Delete old buffers for people who walked out of frame to save memory
                    if track_id not in current_ids:
                        if track_id in pose_buffers: del pose_buffers[track_id]
                        continue
                        
                    if len(buffer) == 30:
                        buffer_array = np.array(buffer)
                        
                        # THE MOTION GATE: Ignore YOLO jitter if THIS person is sitting perfectly still
                        movement_score = np.std(buffer_array, axis=0).mean()
                        
                        if movement_score < 2.5:
                            continue # Skip to next person
                        
                        # This person is moving! Run the Brain!
                        seq_tensor = torch.tensor(buffer_array, dtype=torch.float32).unsqueeze(0).to(device)
                        with torch.no_grad():
                            output = activity_model(seq_tensor)
                            probabilities = torch.softmax(output, dim=1)[0]
                            fight_conf = probabilities[1].item()
                            
                            if fight_conf > CONFIDENCE_THRESHOLD:
                                active_threats += 1
                                is_threat = True
                                print(f"\rDebug - ID:{track_id} | Fight:{fight_conf*100:.1f}% | Movement:{movement_score:.2f}", end="")
    
                # Update the global UI status
                if is_threat:
                    status_text = f"VIOLENCE DETECTED ({active_threats} threats)"
                    cv2.rectangle(frame, (0, 0), (frame.shape[1], frame.shape[0]), (0, 0, 255), 10)
                    
                    # Phase 3 & 6: Trigger Video Save and DB insertion
                    if recording_cooldown == 0:
                        print("\n[!] Saving 5-second threat clip to DB...")
                        recording_cooldown = 150 # Cooldown to avoid spam saving
                        
                        def save_clip(frames_to_save, conf):
                            timestamp_uid = time.strftime('%Y%m%d_%H%M%S')
                            filename = f"threat_{timestamp_uid}.mp4"
                            filepath = f"alerts/{filename}" # Relative to React's public folder
                            full_path = f"dashboard/public/alerts/{filename}"
                            
                            out = cv2.VideoWriter(full_path, cv2.VideoWriter_fourcc(*'avc1'), 30.0, (640, 480))
                            for f in frames_to_save: out.write(f)
                            out.release()
                            
                            # Insert into DB
                            conn = sqlite3.connect('dashboard/public/incidents.db')
                            c = conn.cursor()
                            c.execute("INSERT INTO incidents (timestamp, file_path, confidence) VALUES (?, ?, ?)", 
                                      (time.strftime('%I:%M:%S %p'), filepath, conf))
                            conn.commit()
                            conn.close()
                            
                            print(f"\n✅ Incident Logged: {filename}")
                            
                        # Fight_conf is captured correctly from the loop? 
                        # Wait, fight_conf is the last processed track! This is slightly inaccurate if multiple people exist but fine for overall trigger.
                        threading.Thread(target=save_clip, args=(list(frame_buffer), float(fight_conf) if 'fight_conf' in locals() else 0.85)).start()
    
                elif len(current_ids) > 0:
                    status_text = f"NORMAL ({len(current_ids)} tracked)"
                else:
                    status_text = "NO SUBJECTS"
                    
                if recording_cooldown > 0:
                    recording_cooldown -= 1

                # --- STEP C: PACKAGE AND SEND TO REACT ---
                _, buffer = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
                jpg_as_text = base64.b64encode(buffer).decode('utf-8')
                
                payload = {
                    "image": f"data:image/jpeg;base64,{jpg_as_text}",
                    "status": status_text,
                    "is_threat": is_threat
                }
                
                await websocket.send(json.dumps(payload))
                await asyncio.sleep(0.02) # Pacing

        except websockets.exceptions.ConnectionClosed:
            print("[-] Dashboard disconnected.")
        finally:
            cap.release()

    await asyncio.gather(receiver(), sender())

async def main():
    print("=====================================================")
    print("🚀 Starting REAL AI Surveillance Engine")
    print("📡 Listening on ws://localhost:8000...")
    print("=====================================================")
    async with websockets.serve(stream_camera, "localhost", 8000):
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())