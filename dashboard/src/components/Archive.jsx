import React, { useState } from 'react';

const Archive = ({ history }) => {
  const [playingVideo, setPlayingVideo] = useState(null);

  if (!history || history.length === 0) {
    return (
      <div className="archive-container glass-panel empty">
        <div className="empty-message">
          <svg style={{width:'48px', height:'48px', opacity: 0.5}} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          <p>No incidents recorded in the archive.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="archive-container glass-panel">
      <div className="archive-header">
        <h2>INCIDENT HISTORY DATABASE</h2>
        <span>{history.length} Records</span>
      </div>

      <div className="archive-grid">
        {history.map((record, index) => (
          <div key={index} className="archive-card">
            <div className="card-video-wrapper">
              {playingVideo === record.file ? (
                <video 
                  src={`/${record.file}`} 
                  autoPlay 
                  controls
                  className="archive-video"
                  onEnded={() => setPlayingVideo(null)}
                />
              ) : (
                <div className="video-thumbnail" onClick={() => setPlayingVideo(record.file)}>
                  <div className="play-button">▶</div>
                  <div className="thumbnail-placeholder"></div>
                </div>
              )}
            </div>
            
            <div className="card-details">
              <div className="card-time">{record.time}</div>
              <div className="card-confidence">
                Threat Confidence: <span>{(record.confidence * 100).toFixed(1)}%</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Archive;
