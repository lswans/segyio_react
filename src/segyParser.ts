// Minimal SEGY client-side parser for textual + binary header and basic trace access.
// Not a full SEGY implementation — extracts common binary header fields and textual header.

export type BinaryHeader = {
  sample_interval_us?: number
  num_samples_per_trace?: number
  format_code?: number
  measurement_system_code?: number
  segy_revision?: number
}

export type ParsedHeaders = {
  textHeader?: string
  binaryHeader?: BinaryHeader
}

async function readSlice(file: File, start: number, length: number): Promise<ArrayBuffer> {
  const blob = file.slice(start, start + length)
  return await blob.arrayBuffer()
}

function decodeAscii(buf: Uint8Array) {
  // convert to simple ASCII string, replace non-printable with dot
  const s = String.fromCharCode(...Array.from(buf))
  return s.replace(/[\x00-\x1F\x7F]/g, '.')
}

export async function parseHeaders(file: File): Promise<ParsedHeaders> {
  // Read first 3600 bytes (3200 text + 400 binary)
  const total = Math.min(file.size, 3600)
  const ab = await readSlice(file, 0, total)
  const u8 = new Uint8Array(ab)

  const result: ParsedHeaders = {}

  if (u8.length >= 3200) {
    const textBytes = u8.subarray(0, 3200)
    // Attempt ASCII decode (simple heuristic); if many non-printables, still show ASCII
    result.textHeader = decodeAscii(textBytes)
  }

  if (u8.length >= 3600) {
    const binBytes = u8.subarray(3200, 3600)
    const dv = new DataView(binBytes.buffer)
    const getInt16 = (off: number) => dv.getInt16(off, false)
  // helpers
  // const getUint16 = (off: number) => dv.getUint16(off, false)
  // const getInt32 = (off: number) => dv.getInt32(off, false)

    // Offsets are relative to the binary header start
    const sample_interval_us = getInt16(16) // bytes 17-18
    const num_samples_per_trace = getInt16(20) // bytes 21-22
    const format_code = getInt16(24) // bytes 25-26
    const measurement_system_code = getInt16(54) // bytes 55-56
    const segy_revision = getInt16(300) // bytes 301-302

    result.binaryHeader = {
      sample_interval_us: sample_interval_us > 0 ? sample_interval_us : undefined,
      num_samples_per_trace: num_samples_per_trace > 0 ? num_samples_per_trace : undefined,
      format_code: format_code > 0 ? format_code : undefined,
      measurement_system_code: measurement_system_code > 0 ? measurement_system_code : undefined,
      segy_revision: segy_revision > 0 ? segy_revision : undefined,
    }
  }

  return result
}

// Helper to compute bytes per sample from format code
export function bytesPerSample(formatCode?: number) {
  switch (formatCode) {
    case 1: // 4-byte IBM
    case 2: // 4-byte int
    case 5: // 4-byte IEEE
      return 4
    case 3: // 2-byte int
      return 2
    case 8: // 1-byte int
      return 1
    default:
      return 4
  }
}
