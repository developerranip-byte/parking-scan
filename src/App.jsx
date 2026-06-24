import React, { useState } from 'react'
import CameraPopup from './components/CameraPopup'

export default function App() {
  const [open, setOpen] = useState(true)
  const [lastCapture, setLastCapture] = useState(null)

  return (
    <div className="app">
      <h1>Hello, React + Vite!</h1>
      <p>Welcome to your new app.</p>
      <CameraPopup
        open={open}
        onClose={() => setOpen(false)}
        onCapture={(dataUrl) => setLastCapture(dataUrl)}
      />
      {lastCapture && (
        <div style={{ marginTop: 16 }}>
          <h3>Last capture</h3>
          <img src={lastCapture} alt="last capture" style={{ maxWidth: 300 }} />
        </div>
      )}
    </div>
  )
}
