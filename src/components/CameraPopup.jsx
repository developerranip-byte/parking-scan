import React, { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { createWorker } from 'tesseract.js'

const DB_NAME = 'ocrTextDB'
const DB_VERSION = 1
const STORE_NAME = 'ocrTexts'

function openDb() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = event.target.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function saveOcrText(text) {
  const db = await openDb()
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const store = tx.objectStore(STORE_NAME)
  const record = {
    text,
    capturedAt: new Date().toISOString(),
  }

  return new Promise((resolve, reject) => {
    const request = store.add(record)
    request.onsuccess = () => {
      tx.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
    }
    request.onerror = () => {
      db.close()
      reject(request.error)
    }
  })
}

async function getSavedOcrTexts() {
  const db = await openDb()
  const tx = db.transaction(STORE_NAME, 'readonly')
  const store = tx.objectStore(STORE_NAME)

  return new Promise((resolve, reject) => {
    const request = store.getAll()
    request.onsuccess = () => {
      db.close()
      resolve(request.result || [])
    }
    request.onerror = () => {
      db.close()
      reject(request.error)
    }
  })
}

async function deleteSavedOcrText(id) {
  const db = await openDb()
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const store = tx.objectStore(STORE_NAME)

  return new Promise((resolve, reject) => {
    const request = store.delete(id)
    request.onsuccess = () => {
      db.close()
      resolve(true)
    }
    request.onerror = () => {
      db.close()
      reject(request.error)
    }
  })
}

async function clearAllSavedOcrTexts() {
  const db = await openDb()
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const store = tx.objectStore(STORE_NAME)

  return new Promise((resolve, reject) => {
    const request = store.clear()
    request.onsuccess = () => {
      db.close()
      resolve(true)
    }
    request.onerror = () => {
      db.close()
      reject(request.error)
    }
  })
}

export default function CameraPopup({ open, onClose, onCapture }) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const rafRef = useRef(null)
  const streamRef = useRef(null)
  const workerRef = useRef(null)
  const [workerReady, setWorkerReady] = useState(false)
  const [qrResult, setQrResult] = useState(null)
  const [captured, setCaptured] = useState(null)
  const [ocrText, setOcrText] = useState('')
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrError, setOcrError] = useState(null)
  const [saveMessage, setSaveMessage] = useState('')
  const [deleteMessage, setDeleteMessage] = useState('')
  const [savedItems, setSavedItems] = useState([])
  const [savedLoading, setSavedLoading] = useState(false)
  const [savedError, setSavedError] = useState(null)
  const [autoCapture, setAutoCapture] = useState(true)
  const [plateDetected, setPlateDetected] = useState(null)
  const autoCaptureLockRef = useRef(false)

  useEffect(() => {
    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          startScanning()
        }
      } catch (e) {
        console.error('Camera permission/error', e)
      }
    }

    function stop() {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop())
        streamRef.current = null
      }
    }

    if (!streamRef.current) start()

    return () => stop()
  }, [])

  useEffect(() => {
    let cancelled = false

    async function initWorker() {
      const worker = await createWorker({ logger: () => {} })
      await worker.load()
      await worker.loadLanguage('eng')
      await worker.initialize('eng')
      if (!cancelled) {
        workerRef.current = worker
        setWorkerReady(true)
      } else {
        await worker.terminate()
      }
    }

    initWorker()

    return () => {
      cancelled = true
      if (workerRef.current) {
        workerRef.current.terminate()
      }
    }
  }, [])

  function startScanning() {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const ctx = canvas.getContext('2d')

    const scan = () => {
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const code = jsQR(imageData.data, imageData.width, imageData.height)
        if (code) {
          setQrResult(code.data)
        }
      }
      rafRef.current = requestAnimationFrame(scan)
    }

    rafRef.current = requestAnimationFrame(scan)
  }

  useEffect(() => {
    if (!open || !autoCapture || !workerReady) return

    const autoCaptureInterval = setInterval(async () => {
      if (autoCaptureLockRef.current) return
      autoCaptureLockRef.current = true

      try {
        const video = videoRef.current
        const canvas = canvasRef.current
        if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) return

        const ctx = canvas.getContext('2d')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/png')

        if (workerRef.current) {
          const { data: { text } } = await workerRef.current.recognize(dataUrl)
          const cleanText = text.trim()

          if (cleanText.length > 3 && /[A-Z0-9]{2,}/.test(cleanText)) {
            setPlateDetected(cleanText)
            setCaptured(dataUrl)
            setOcrText(cleanText)
            setAutoCapture(false) // Stop auto capture after detection
            if (typeof onCapture === 'function') {
              onCapture(dataUrl)
            }
            if (cleanText.trim()) {
              await saveOcrText(cleanText)
            }
          }
        }
      } catch (error) {
        console.error('Auto capture OCR error', error)
      } finally {
        autoCaptureLockRef.current = false
      }
    }, 2000)

    return () => clearInterval(autoCaptureInterval)
  }, [open, autoCapture, onCapture, workerReady])

  async function captureImage() {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return
    const ctx = canvas.getContext('2d')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/png')
    setCaptured(dataUrl)
    setOcrText('')
    setOcrError(null)
    setSaveMessage('')
    setSavedError(null)

    if (onCapture) onCapture(dataUrl)

    if (!workerRef.current) {
      setOcrError('OCR engine is not ready yet. Try again in a moment.')
      return
    }

    setSavedItems([])
    setSavedError(null)
    setOcrLoading(true)
    try {
      const { data: { text } } = await workerRef.current.recognize(dataUrl)
      setOcrText(text)
      if (text.trim()) {
        await saveOcrText(text)
        setSaveMessage('OCR result saved to IndexedDB.')
      } else {
        setSaveMessage('No text found to save.')
      }
    } catch (error) {
      console.error('OCR error', error)
      setOcrError('Text recognition failed. Please try again.')
    } finally {
      setOcrLoading(false)
    }
  }

  async function loadSavedValues() {
    setSavedLoading(true)
    setSavedError(null)
    setSavedItems([])
    setDeleteMessage('')
    try {
      const items = await getSavedOcrTexts()
      setSavedItems(items)
    } catch (error) {
      console.error('Load saved values error', error)
      setSavedError('Unable to load saved values.')
    } finally {
      setSavedLoading(false)
    }
  }

  async function handleDeleteItem(id) {
    setDeleteMessage('')
    setSavedError(null)
    try {
      await deleteSavedOcrText(id)
      setSavedItems(prev => prev.filter(item => item.id !== id))
      setDeleteMessage('Saved value deleted.')
    } catch (error) {
      console.error('Delete saved value error', error)
      setSavedError('Unable to delete saved value.')
    }
  }

  async function handleDeleteAll() {
    setDeleteMessage('')
    setSavedError(null)
    if (!window.confirm('Delete all saved OCR values?')) return
    try {
      await clearAllSavedOcrTexts()
      setSavedItems([])
      setDeleteMessage('All saved values deleted.')
    } catch (error) {
      console.error('Delete all saved values error', error)
      setSavedError('Unable to delete all saved values.')
    }
  }

  return (
    <div className="camera-modal" style={{ display: open ? 'flex' : 'none' }}>
      <div className="camera-content">
        <button className="camera-close" onClick={onClose}>Close</button>
        <video ref={videoRef} className="camera-video" playsInline muted />
        <canvas ref={canvasRef} style={{ display: 'none' }} />
        <div className="camera-controls">
          <button onClick={captureImage} disabled={ocrLoading}>
            {ocrLoading ? 'Reading text...' : 'Capture Photo'}
          </button>
          <button onClick={loadSavedValues} disabled={savedLoading}>
            {savedLoading ? 'Loading saved values...' : 'Show Saved Values'}
          </button>
          <button onClick={handleDeleteAll} disabled={savedLoading || savedItems.length === 0} style={{ marginLeft: '8px' }}>
            Delete All Saved Values
          </button>
          <label style={{ fontSize: '12px', marginLeft: '8px' }}>
            <input
              type="checkbox"
              checked={autoCapture}
              onChange={(e) => setAutoCapture(e.target.checked)}
            />
            Auto Capture
          </label>
          {qrResult && <div className="qr-result">QR: {qrResult}</div>}
          {ocrError && <div className="ocr-error">{ocrError}</div>}
          {saveMessage && <div className="ocr-save-message">{saveMessage}</div>}
          {savedError && <div className="ocr-error">{savedError}</div>}
          {ocrText && (
            <div className="ocr-result">
              <h4>Recognized text</h4>
              <pre>{ocrText}</pre>
            </div>
          )}
          {savedItems.length > 0 && (
            <div className="saved-list">
              <h4>Saved OCR values</h4>
              <ul>
                {savedItems.map(item => (
                  <li key={item.id}>
                    <div>
                      <strong>{new Date(item.capturedAt).toLocaleString()}:</strong>
                      <span> {item.text}</span>
                    </div>
                    <button className="saved-delete" onClick={() => handleDeleteItem(item.id)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {plateDetected && (
            <div className="plate-popup">
              <div className="plate-content">
                <h3>Number Plate Detected!</h3>
                <p className="plate-text">{plateDetected}</p>
                <button onClick={() => {
                  setAutoCapture(true)
                  setPlateDetected(null)
                }}>Close</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
