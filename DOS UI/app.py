# Install required packages: pip install flask flask-socketio
from flask import Flask, render_template, jsonify, request
from flask_socketio import SocketIO, emit
import time
from collections import defaultdict, deque
import threading
from threading import Lock
import json

app = Flask(__name__)
app.config['SECRET_KEY'] = 'your-secret-key'
socketio = SocketIO(app)

class AttackMonitor:
    def __init__(self):
        self.websites = {}
        self.attack_logs = defaultdict(list)
        self.lock = Lock()
        
    def add_website(self, url):
        with self.lock:
            if url not in self.websites:
                self.websites[url] = {
                    'total_attacks': 0,
                    'attacks_per_minute': deque(maxlen=60),
                    'start_time': time.time(),
                    'last_attack': None
                }
                return True
        return False
    
    def record_attack(self, url, attack_type="Unknown", source_ip="Unknown"):
        with self.lock:
            if url not in self.websites:
                return False
                
            current_time = time.time()
            attack_data = {
                'timestamp': current_time,
                'type': attack_type,
                'source_ip': source_ip,
                'minute': int(current_time // 60)
            }
            
            self.attack_logs[url].append(attack_data)
            self.websites[url]['total_attacks'] += 1
            self.websites[url]['last_attack'] = current_time
            
            # Calculate current APM
            current_minute = attack_data['minute']
            recent_attacks = sum(
                1 for attack in self.attack_logs[url] 
                if attack['minute'] == current_minute
            )
            
            if not self.websites[url]['attacks_per_minute'] or \
               self.websites[url]['attacks_per_minute'][-1][0] != current_minute:
                self.websites[url]['attacks_per_minute'].append([current_minute, recent_attacks])
            else:
                self.websites[url]['attacks_per_minute'][-1][1] = recent_attacks
                
            return True

class AttackSimulator:
    def __init__(self, monitor):
        self.monitor = monitor
        self.active_attacks = {}
        self.lock = Lock()

    def start_attack(self, url, rate):
        with self.lock:
            if url in self.active_attacks:
                return False
            
            stop_event = threading.Event()
            thread = threading.Thread(target=self._attack_loop, args=(url, rate, stop_event))
            thread.daemon = True
            
            self.active_attacks[url] = {
                'stop_event': stop_event,
                'thread': thread,
                'rate': rate
            }
            thread.start()
            return True

    def stop_attack(self, url):
        with self.lock:
            if url in self.active_attacks:
                self.active_attacks[url]['stop_event'].set()
                del self.active_attacks[url]
                return True
        return False

    def _attack_loop(self, url, rate, stop_event):
        import random
        attack_types = ["TCP_FLOOD", "UDP_FLOOD", "SYN_ACK_REJECT", "ICMP_ECHO_STORM"]
        interval = 1.0 / max(1, rate)
        
        while not stop_event.is_set():
            a_type = random.choice(attack_types)
            self.monitor.record_attack(url, attack_type=a_type, source_ip=f"192.168.{random.randint(1,255)}.{random.randint(1,255)}")
            
            # Generate a small hex dump snippet for "Packet Inspection" effect
            hex_data = " ".join([f"{random.randint(0, 255):02X}" for _ in range(16)])
            
            with app.app_context():
                stats = get_stats(url)
                if stats:
                    socketio.emit('attack_update', {
                        'website': url,
                        'attack_type': a_type,
                        'hex_dump': f"0x{random.randint(4000, 9999):X}: {hex_data}",
                        'stats': stats
                    })
            
            time.sleep(interval)

monitor = AttackMonitor()
simulator = AttackSimulator(monitor)

@app.route('/start_attack', methods=['POST'])
def start_attack_route():
    data = request.json
    url = data.get('url')
    rate = int(data.get('rate', 1))
    
    if not url:
        return jsonify({'error': 'URL is required'}), 400
        
    if simulator.start_attack(url, rate):
        return jsonify({'success': True, 'message': f'Attack started on {url} at {rate} rps'})
    else:
        return jsonify({'error': 'Attack already in progress'}), 400

@app.route('/stop_attack', methods=['POST'])
def stop_attack_route():
    data = request.json
    url = data.get('url')
    
    if not url:
        return jsonify({'error': 'URL is required'}), 400
        
    if simulator.stop_attack(url):
        return jsonify({'success': True, 'message': f'Attack stopped for {url}'})
    else:
        return jsonify({'error': 'No active attack found'}), 400

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/add_website', methods=['POST'])
def add_website():
    data = request.json
    url = data.get('url')
    
    if not url:
        return jsonify({'error': 'URL is required'}), 400
    
    if monitor.add_website(url):
        return jsonify({'success': True, 'message': f'Website {url} added'})
    else:
        return jsonify({'error': 'Website already exists'}), 400

@app.route('/record_attack', methods=['POST'])
def record_attack():
    data = request.json
    url = data.get('url')
    attack_type = data.get('type', 'Unknown')
    source_ip = data.get('source_ip', 'Unknown')
    
    if not url:
        return jsonify({'error': 'URL is required'}), 400
    
    if monitor.record_attack(url, attack_type, source_ip):
        # Broadcast update via WebSocket
        stats = get_stats(url)
        socketio.emit('attack_update', {
            'website': url,
            'attack_type': attack_type,
            'source_ip': source_ip,
            'stats': stats
        })
        return jsonify({'success': True})
    else:
        return jsonify({'error': 'Website not found'}), 404

@app.route('/stats/<path:url>')
def get_stats(url):
    with monitor.lock:
        if url not in monitor.websites:
            return None
            
        website_data = monitor.websites[url]
        current_time = time.time()
        current_minute = int(current_time // 60)
        
        # Optimize APM history retrieval from pre-calculated deque
        apm_history_map = {entry[0]: entry[1] for entry in website_data['attacks_per_minute']}
        apm_data = []
        for i in range(60):
            minute = current_minute - i
            count = apm_history_map.get(minute, 0)
            apm_data.append({
                'minute': f"-{i}",
                'attacks': count
            })
        
        return {
            'website': url,
            'total_attacks': website_data['total_attacks'],
            'current_apm': website_data['attacks_per_minute'][-1][1] if website_data['attacks_per_minute'] else 0,
            'apm_history': list(reversed(apm_data)),
            'monitoring_duration': current_time - website_data['start_time'],
            'last_attack': website_data['last_attack'],
            'status': 'Under Attack' if (website_data['attacks_per_minute'] and website_data['attacks_per_minute'][-1][0] == current_minute and website_data['attacks_per_minute'][-1][1] > 0) else 'Normal'
        }

@app.route('/all_stats')
def get_all_stats():
    with monitor.lock:
        stats = []
        for url in monitor.websites:
            stats.append(get_stats(url))
        return jsonify(stats)

if __name__ == '__main__':
    socketio.run(app, debug=True, port=5000)