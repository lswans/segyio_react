import React, { useState, useMemo } from 'react'
import { Upload, AlertCircle, Loader2 } from 'lucide-react'
import Plot from 'react-plotly.js'

const SeismicViewer: React.FC = () => {
  const [file, setFile] = useState<File | null>(null)
  const [plotData, setPlotData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [hovering, setHovering] = useState(false)
  // zoom = percent of traces to show (100 = all)
  const [zoomPercent, setZoomPercent] = useState<number>(100)
  // gain multiplier for amplitude
  const [gain, setGain] = useState<number>(1)

  

  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const processSelectedFile = (selectedFile: File | null) => {
    if (!selectedFile) return
    if (!/\.(sgy|segy)$/i.test(selectedFile.name)) {
      setError('Please upload a .sgy or .segy file')
      return
    }
    setFile(selectedFile)
    setError(null)
    uploadFile(selectedFile)
  }

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files && e.target.files[0]
    processSelectedFile(selectedFile ?? null)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
    const f = e.dataTransfer?.files && e.dataTransfer.files[0]
    if (f) processSelectedFile(f)
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(true)
  }

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOver(false)
  }

  const triggerFileSelect = () => {
    if (fileInputRef.current) fileInputRef.current.click()
  }

  const uploadFile = async (fileToUpload: File) => {
    setLoading(true)
    setError(null)
    setPlotData(null)

    const formData = new FormData()
    formData.append('file', fileToUpload)

    try {
      const response = await fetch('http://localhost:5000/api/parse-segy', {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }))
        throw new Error(errorData.error || 'Failed to parse SEG-Y file')
      }

      const data = await response.json()
      setPlotData(data)
    } catch (err: any) {
      setError(err.message || 'Upload failed')
    } finally {
      setLoading(false)
    }
  }

  // Derived / transformed z data after applying gain and zoom
  const transformed = useMemo(() => {
    if (!plotData || !plotData.data) return null
    const z: number[][] = plotData.data
    const nTraces = plotData.num_traces || (z[0] ? z[0].length : 0)
    const tracesToShow = Math.max(1, Math.floor((zoomPercent / 100) * nTraces))
    const start = Math.max(0, Math.floor((nTraces - tracesToShow) / 2))
    const end = Math.min(nTraces, start + tracesToShow)

    // z is likely [samples][traces] or [traces][samples]. We'll handle common [samples][traces]
    // If inner arrays length equals nTraces, treat as samples x traces.
    const isSamplesXTraces = Array.isArray(z) && z.length > 0 && Array.isArray(z[0]) && z[0].length === nTraces

    if (isSamplesXTraces) {
      // slice each sample row to selected traces and apply gain
      return z.map((row) => row.slice(start, end).map((v: number) => (v ?? 0) * gain))
    }

    // fallback: try transpose if needed
    try {
      // treat z as traces x samples -> transpose to samples x traces
      const transposed = z[0].map((_: any, colIndex: number) => z.map((row: any) => row[colIndex]))
      const sliced = transposed.map((row) => row.slice(start, end).map((v: number) => (v ?? 0) * gain))
      return sliced
    } catch {
      return z
    }
  }, [plotData, gain, zoomPercent])

  // view mode: 'heatmap' or 'amplitude' (wiggle/offset traces)
  // Default to amplitude view
  const [viewMode, setViewMode] = useState<'heatmap' | 'amplitude'>('amplitude')

  // friendly axis labels: convert backend 'Depth/Time (ft or ms)' to 'Depth (ft)'
  const displayDepthLabel = useMemo(() => {
    if (!plotData) return 'Sample'
    const yLabel = String(plotData.y_label || plotData?.metadata?.y_label || '')
    if (/ft/i.test(yLabel)) return 'Depth (ft)'
    if (/m(\b|eters?)/i.test(yLabel)) return 'Depth (m)'
    return plotData.y_label || 'Sample'
  }, [plotData])

  const timeAxisLabel = useMemo(() => {
    if (!plotData) return 'Time'
    if (plotData?.metadata?.sample_interval_ms) return 'Time (ms)'
    return 'Time'
  }, [plotData])

  // Build Plotly traces depending on viewMode
  const plotlyData = useMemo(() => {
    if (!plotData) return []

    if (viewMode === 'heatmap') {
      return [
        {
          z: transformed ?? plotData.data,
          type: 'heatmap',
          colorscale: 'RdBu',
          reversescale: true,
          colorbar: { title: { text: 'Amplitude' } },
        },
      ]
    }

    // amplitude (wiggle) view: build multiple scatter traces (one per trace)
    const z = transformed ?? plotData.data
    // Ensure z is samples x traces
    if (!Array.isArray(z) || z.length === 0 || !Array.isArray(z[0])) return []
    const samples = z.length
    const nTraces = z[0].length

    // derive time axis from sample_range if available
    let yAxis: number[] = Array.from({ length: samples }, (_, i) => i)
    if (plotData.sample_range && samples > 0) {
      const [s0, s1] = plotData.sample_range
      const step = (s1 - s0) / Math.max(1, samples - 1)
      yAxis = Array.from({ length: samples }, (_, i) => s0 + i * step)
    }

    // compute global absolute max for scaling amplitude
    let globalMax = 0
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < nTraces; j++) {
        const v = Math.abs(z[i][j] ?? 0)
        if (v > globalMax) globalMax = v
      }
    }
    if (globalMax === 0) globalMax = 1

    const traceSpacing = 1 // spacing between trace offsets (1 unit)
    const ampScale = (traceSpacing * 0.8) / globalMax

    const traces: any[] = []
    for (let j = 0; j < nTraces; j++) {
      // Now amplitude is mapped to the y-axis (swapped axes): x = time/samples, y = amplitude + trace offset
      const ampY = Array.from({ length: samples }, (_, i) => (z[i][j] ?? 0) * ampScale + j)
      traces.push({ x: yAxis, y: ampY, mode: 'lines', line: { width: 1 }, name: `Trace ${j}` })
    }

    return traces
  }, [plotData, transformed, viewMode])

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 p-6">
      <div className="max-w-8xl mx-auto">
        {/* Top bar with minimalist upload button */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-white">SEG-Y Seismic Viewer</h1>
            <p className="text-slate-400 text-sm">Upload your seismic data files for visualization</p>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              id="file-upload-top"
              accept=".sgy,.segy"
              onChange={handleFileInput}
              style={{ display: 'none' }}
            />

            <div
              role="button"
              tabIndex={0}
              onClick={triggerFileSelect}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragEnter={handleDragOver}
              onDragLeave={handleDragLeave}
              onMouseEnter={() => setHovering(true)}
              onMouseLeave={() => setHovering(false)}
              className="inline-flex items-center gap-2 px-3 py-1.5 border border-slate-600 text-slate-200 rounded-md bg-transparent hover:bg-slate-800/60"
              style={{ outline: dragOver ? '2px dashed rgba(148,163,184,0.6)' : 'none', cursor: hovering ? 'pointer' : 'default' }}
            >
              <Upload className="h-4 w-4 text-slate-200" />
              <span className="text-sm">Upload .sgy / .segy</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-900/50 border border-red-700 rounded flex items-center gap-3">
            <AlertCircle className="h-4 w-4 text-red-400" />
            <p className="text-red-200 text-sm">{error}</p>
          </div>
        )}

        {loading && (
          <div className="mb-4 p-3 bg-blue-900/50 border border-blue-700 rounded flex items-center gap-3">
            <Loader2 className="h-4 w-4 text-blue-400 animate-spin" />
            <p className="text-blue-200 text-sm">Processing SEG-Y file...</p>
          </div>
        )}

        {/* Main content: left summary, right plot + controls */}
        <div className="flex gap-6">
          {/* Left: File Summary (visible when file/plotData exists) */}
          <div className="w-80 flex-shrink-0">
            <div className="bg-slate-800/50 rounded-md p-4 border border-slate-700">
              <h3 className="text-sm font-medium text-slate-200 mb-2">File Summary</h3>
              <p className="text-sm text-slate-400 mb-3">{file ? file.name : 'No file selected'}</p>

              {plotData ? (
                <div className="bg-slate-900/30 p-3 rounded">
                  <h4 className="text-xs text-slate-300 font-semibold mb-2">Dataset Details</h4>
                  <div className="text-sm text-slate-300 space-y-1">
                    {/* file name */}
                    <div className="flex justify-between"><span className="text-slate-400">File name: </span><span className="text-slate-200">{file?.name ?? 'Unknown'}</span></div>
                    {/* file size */}
                    <div className="flex justify-between"><span className="text-slate-400">File size: </span><span className="text-slate-200">{file ? `${(file.size / 1024).toFixed(1)} KB` : 'Unknown'}</span></div>
                    {/* revision (from backend metadata.segy_revision) */}
                    <div className="flex justify-between"><span className="text-slate-400">Revision: </span><span className="text-slate-200">{plotData?.metadata?.segy_revision ?? plotData.revision ?? 'Unknown'}</span></div>
                    {/* file format */}
                    <div className="flex justify-between"><span className="text-slate-400">Format: </span><span className="text-slate-200">{file?.name ? file.name.split('.').pop()?.toLowerCase() : (plotData.format ?? 'sgy')}</span></div>
                    {/* number of traces */}
                    <div className="flex justify-between"><span className="text-slate-400">Traces: </span><span className="text-slate-200">{plotData.num_traces ?? 'Unknown'}</span></div>
                    {/* samples per trace */}
                    <div className="flex justify-between"><span className="text-slate-400">Samples / trace: </span><span className="text-slate-200">{plotData.num_samples ?? 'Unknown'}</span></div>
                    {/* sample interval */}
                    <div className="flex justify-between"><span className="text-slate-400">Sample interval: </span><span className="text-slate-200">{(plotData.sample_interval ?? plotData.sample_rate) ?? (plotData.sample_range ? ((plotData.sample_range[1] - plotData.sample_range[0]) / Math.max(1, (plotData.num_samples ?? 1) - 1)) : 'Unknown')}</span></div>
                    {/* total duration */}
                    <div className="flex justify-between"><span className="text-slate-400">Total duration: </span><span className="text-slate-200">{plotData.total_duration ?? (plotData.sample_interval && plotData.num_samples ? `${(plotData.sample_interval * plotData.num_samples).toFixed(3)}` : (plotData.sample_range ? `${(plotData.sample_range[1] - plotData.sample_range[0]).toFixed(3)}` : 'Unknown'))}</span></div>
                    {/* units (measurement system from backend metadata) */}
                    <div className="flex justify-between"><span className="text-slate-400">Units: </span><span className="text-slate-200">{plotData?.metadata?.measurement_system ?? plotData.units ?? plotData.distance_units ?? 'Unknown'}</span></div>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-slate-500">Upload a .sgy/.segy file to see details</div>
              )}
            </div>
          </div>

          {/* Right: Controls + Plot */}
          <div className="flex-1">
            <div className="bg-slate-800/50 rounded-md p-4 border border-slate-700 mb-4">
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-center gap-6">
                  <div className="text-sm text-slate-300">Zoom</div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={zoomPercent}
                    onChange={(e) => setZoomPercent(Number(e.target.value))}
                    className="w-48"
                  />
                  <div className="text-sm text-slate-200 w-12 text-right">{zoomPercent}%</div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-sm text-slate-300">Gain</div>
                  <input
                    type="range"
                    min={0.1}
                    max={5}
                    step={0.1}
                    value={gain}
                    onChange={(e) => setGain(Number(e.target.value))}
                    className="w-40"
                  />
                  <div className="text-sm text-slate-200 w-12 text-right">x{gain}</div>
                </div>

                <div className="flex items-center gap-3">
                  <label className="text-sm text-slate-300">View</label>
                  <select
                    value={viewMode}
                    onChange={(e) => setViewMode(e.target.value as 'heatmap' | 'amplitude')}
                    className="bg-slate-800/40 text-slate-200 p-1 rounded"
                  >
                    <option value="heatmap">Heatmap</option>
                    <option value="amplitude">Amplitude</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-md p-3">
              <Plot
                data={plotlyData}
                layout={{
                  title: { text: viewMode === 'heatmap' ? '2D Seismic Data (Heatmap)' : 'Amplitude vs Time (Wiggle)' },
                  xaxis: viewMode === 'heatmap'
                    ? {
                        title: { text: 'Trace Number' },
                        range: transformed ? [0, (transformed[0] || []).length] : [0, plotData?.num_traces || 0],
                      }
                    : {
                        // amplitude view: x is the time/sample axis
                        title: { text: timeAxisLabel },
                        range: plotData ? [plotData.sample_range?.[0], plotData.sample_range?.[1]] : undefined,
                        autorange: plotData ? false : true,
                      },
                  yaxis: viewMode === 'heatmap'
                    ? {
                        title: { text: displayDepthLabel },
                        range: plotData ? [plotData.sample_range?.[1], plotData.sample_range?.[0]] : undefined,
                        autorange: plotData ? false : true,
                      }
                    : {
                        // amplitude view: y is amplitude with offsets per trace
                        title: { text: 'Amplitude (offset per trace)' },
                        autorange: true,
                      },
                  autosize: true,
                  height: 600,
                  margin: { l: 80, r: 80, t: 80, b: 80 },
                }}
                config={{ responsive: true, displayModeBar: true, modeBarButtonsToRemove: ['lasso2d', 'select2d'] }}
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SeismicViewer
