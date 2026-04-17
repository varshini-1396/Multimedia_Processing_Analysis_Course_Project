import React, { useRef, useEffect } from 'react';

const LogPanel = ({ logs }) => {
  const listRef = useRef(null);

  // Auto-scroll to bottom when new logs are added
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div className="log-panel glass-panel">
      <div className="log-header">
        <span>Incident Logs</span>
        <span className="log-count">{logs.length} Events</span>
      </div>
      
      <div className="log-list" ref={listRef}>
        {logs.length === 0 ? (
          <div className="no-logs">No incidents recorded yet.</div>
        ) : (
          logs.map((log, index) => (
            <div key={index} className={`log-item ${log.isThreat ? 'threat' : ''}`}>
              <div className="log-time">{log.time}</div>
              <div className="log-message">{log.message}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default LogPanel;
