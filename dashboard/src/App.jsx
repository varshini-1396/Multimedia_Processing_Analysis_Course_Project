import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import VideoFeed from './components/VideoFeed';
import LogPanel from './components/LogPanel';
import Archive from './components/Archive';
import './index.css';

function App() {
  const [frame, setFrame] = useState(null);
  const [status, setStatus] = useState('SYSTEM OFFLINE');
  const [isThreat, setIsThreat] = useState(false);
  const [logs, setLogs] = useState([]);
  const [threshold, setThreshold] = useState(0.85);
  const [activeTab, setActiveTab] = useState('live');
  const [history, setHistory] = useState([]);
  
  const wsRef = useRef(null);
  const isThreatPrevRef = useRef(false);

  useEffect(() => {
    let reconnectTimeout;
    let isMounted = true;

    const playAlarm = () => {
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        
        if (!window.sysAudioCtx) window.sysAudioCtx = new AudioContext();
        const ctx = window.sysAudioCtx;
        if (ctx.state === 'suspended') ctx.resume();
        
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        
        // High-tech sci-fi ping noise
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.5);
        
        gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
        
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        
        osc.start();
        osc.stop(ctx.currentTime + 0.5);
      } catch (e) {
        console.error("Audio playback blocked by browser.", e);
      }
    };

    const connectWebSocket = () => {
      console.log('Attempting to connect to WebSocket...');
      const ws = new WebSocket('ws://localhost:8000');
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('WebSocket connection established');
        setStatus('SYSTEM ARMED');
        addLog('System online and armed.', false);
        ws.send(JSON.stringify({ threshold }));
        ws.send(JSON.stringify({ action: 'get_history' }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'history') {
            setHistory(data.data);
            return;
          }
          if (data.image) setFrame(data.image);
          if (data.status) setStatus(data.status);
          if (data.is_threat !== undefined) {
            setIsThreat(data.is_threat);
            if (data.is_threat && !isThreatPrevRef.current) {
              addLog(`⚠️ ${data.status || 'VIOLENCE DETECTED'}`, true);
              playAlarm(); // Trigger alarm!
            }
            isThreatPrevRef.current = data.is_threat;
          }
        } catch (error) {
          console.error('Error parsing WebSocket message:', error);
        }
      };

      ws.onclose = () => {
        if (!isMounted) return; // Prevent zombie reconnects when unmounted
        console.log('WebSocket connection closed');
        setStatus('SYSTEM OFFLINE');
        setFrame(null);
        setIsThreat(false);
        addLog('Connection to engine lost.', false);
        reconnectTimeout = setTimeout(connectWebSocket, 5000);
      };

      ws.onerror = (error) => {
        console.error('WebSocket encountered error: ', error);
        ws.close();
      };
    };

    connectWebSocket();

    return () => {
      isMounted = false;
      clearTimeout(reconnectTimeout);
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'archive' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'get_history' }));
    }
  }, [activeTab]);

  const addLog = (message, threatFlag) => {
    const timestamp = new Date().toLocaleTimeString();
    
    setLogs((prevLogs) => {
      const newLogs = [
        ...prevLogs,
        { time: timestamp, message, isThreat: threatFlag }
      ];
      
      // Keep only the most recent 50 logs
      if (newLogs.length > 50) {
        return newLogs.slice(newLogs.length - 50);
      }
      return newLogs;
    });
  };

  const handleThresholdChange = (newThreshold) => {
    setThreshold(newThreshold);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ threshold: newThreshold }));
    }
  };

  return (
    <div className="app-container">
      <Header 
        status={status} 
        isThreat={isThreat} 
        threshold={threshold} 
        onThresholdChange={handleThresholdChange}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />
      
      {activeTab === 'live' ? (
        <main className="main-content">
          <VideoFeed frame={frame} isThreat={isThreat} status={status} />
          <LogPanel logs={logs} />
        </main>
      ) : (
        <Archive history={history} />
      )}
    </div>
  );
}

export default App;
