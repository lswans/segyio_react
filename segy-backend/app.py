from flask import Flask, request, jsonify
from flask_cors import CORS
import segyio
import numpy as np
import os
import tempfile

app = Flask(__name__)
CORS(app)  # Enable CORS for React frontend


def get_measurement_system(code):
    """
    Convert measurement system code to readable string
    SEG-Y Rev 1: Bytes 3254-3255
    1 = meters, 2 = feet
    """
    measurement_systems = {
        1: 'Meters',
        2: 'Feet',
    }
    return measurement_systems.get(code, f'Unknown ({code})')


def get_data_sample_format(code):
    """
    Convert data sample format code to readable string
    SEG-Y: Bytes 3224-3225
    """
    formats = {
        1: '4-byte IBM floating-point',
        2: '4-byte two\'s complement integer',
        3: '2-byte two\'s complement integer',
        4: '4-byte fixed-point with gain',
        5: '4-byte IEEE floating-point',
        8: '1-byte two\'s complement integer',
    }
    return formats.get(code, f'Unknown format ({code})')


@app.route('/api/parse-segy', methods=['POST'])
def parse_segy():
    """
    Endpoint to receive SEG-Y file, parse it, and return data for Plotly
    """
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400

    file = request.files['file']

    if file.filename == '':
        return jsonify({'error': 'No file selected'}), 400

    if not (file.filename.endswith('.sgy') or file.filename.endswith('.segy')):
        return jsonify({'error': 'Invalid file type. Please upload .sgy or .segy file'}), 400

    # Save file temporarily
    with tempfile.NamedTemporaryFile(delete=False, suffix='.sgy') as tmp_file:
        file.save(tmp_file.name)
        temp_path = tmp_file.name

    try:
        # Parse SEG-Y file
        with segyio.open(temp_path, 'r', ignore_geometry=True) as f:
            num_traces = f.tracecount
            num_samples = f.samples.size

            # Read all trace data
            data = f.trace.raw[:]

            # Transpose for Plotly (Plotly expects [samples][traces])
            data_transposed = data.T

            # Convert to list for JSON serialization
            data_list = data_transposed.tolist()

            # Get sample range
            sample_range = [float(f.samples[0]), float(f.samples[-1])]

            # Extract binary header information
            # SEG-Y revision number (bytes 3500-3501)
            segy_revision = f.bin[segyio.BinField.SEGYRevision]

            # Measurement system (bytes 3254-3255)
            measurement_system_code = f.bin[segyio.BinField.MeasurementSystem]
            measurement_system = get_measurement_system(measurement_system_code)

            # Data sample format code (bytes 3224-3225)
            format_code = f.bin[segyio.BinField.Format]
            data_format = get_data_sample_format(format_code)

            # Sample interval in microseconds (bytes 3216-3217)
            sample_interval = f.bin[segyio.BinField.Interval]

            # Determine Y-axis label based on measurement system
            if measurement_system_code == 1:  # Meters
                y_label = 'Depth/Time (m or ms)'
            elif measurement_system_code == 2:  # Feet
                y_label = 'Depth/Time (ft or ms)'
            else:
                y_label = 'Time/Depth'

            # Prepare response
            response_data = {
                'num_traces': num_traces,
                'num_samples': num_samples,
                'data': data_list,
                'sample_range': sample_range,
                'y_label': y_label,
                'filename': file.filename,
                'metadata': {
                    'segy_revision': f'{segy_revision / 256:.1f}',  # Convert to decimal (e.g., 256 -> 1.0)
                    'measurement_system': measurement_system,
                    'measurement_system_code': measurement_system_code,
                    'data_format': data_format,
                    'format_code': format_code,
                    'sample_interval_us': sample_interval,
                    'sample_interval_ms': sample_interval / 1000 if sample_interval > 0 else None,
                }
            }

        return jsonify(response_data), 200

    except Exception as e:
        return jsonify({'error': f'Error parsing SEG-Y file: {str(e)}'}), 500

    finally:
        # Clean up temporary file
        if os.path.exists(temp_path):
            os.remove(temp_path)


@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    return jsonify({'status': 'healthy', 'message': 'SEG-Y Parser API is running'}), 200


if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)