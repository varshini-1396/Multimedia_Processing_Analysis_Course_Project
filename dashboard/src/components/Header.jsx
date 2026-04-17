import React from 'react';

const Header = ({ status, isThreat, threshold, onThresholdChange, activeTab, onTabChange }) => {
  const getBadgeClass = () => {
    switch (status) {
      case 'SYSTEM OFFLINE':
        return 'status-offline';
      case 'VIOLENCE DETECTED':
      case 'THREAT DETECTED':
        return 'status-threat glowing';
      default:
        return 'status-normal';
    }
  };

  const getStatusText = () => {
    if (status === 'SYSTEM OFFLINE') return 'SYSTEM OFFLINE';
    return isThreat ? status : 'SYSTEM ARMED';
  };

  return (
    <header className="header glass-panel">
      <div className="header-left">
        <div className="logo-icon"></div>
        <div className="header-title">
          <h1>PGTT OVERSEER</h1>
          <p>Real-time Kinematic Surveillance Engine</p>
        </div>
      </div>
      
      <nav className="header-nav">
        <button 
          className={`nav-tab ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => onTabChange('live')}
        >
          LIVE FEED
        </button>
        <button 
          className={`nav-tab ${activeTab === 'archive' ? 'active' : ''}`}
          onClick={() => onTabChange('archive')}
        >
          INCIDENT ARCHIVE
        </button>
      </nav>
      
      <div className="header-controls">
        <div className="sensitivity-control">
          <label>THREAT THRESHOLD: <span>{(threshold * 100).toFixed(0)}%</span></label>
          <input 
            type="range" 
            min="0.5" 
            max="0.99" 
            step="0.01" 
            value={threshold} 
            title="Sets the certainty required to trigger a violence alert"
            onChange={(e) => onThresholdChange(parseFloat(e.target.value))}
            className="modern-slider"
          />
        </div>
        
        <div className={`status-badge ${getBadgeClass()}`}>
          <div className="status-dot"></div>
          {getStatusText()}
        </div>
      </div>
    </header>
  );
};

export default Header;
