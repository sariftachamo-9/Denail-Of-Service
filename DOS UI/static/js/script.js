const socket = io();
const monitors = {};
const charts = {};

// Terminal Log System
function logMessage(msg, type = 'info') {
    const terminal = document.getElementById('terminal-feed');
    const entry = document.createElement('div');
    entry.className = `log-entry log-${type}`;
    const ts = new Date().toLocaleTimeString();
    entry.innerHTML = `<span class="log-ts">[${ts}]</span> <span class="log-text">${msg}</span>`;
    terminal.appendChild(entry);
    terminal.scrollTop = terminal.scrollHeight;
}

// Initial Load
fetch('/all_stats')
    .then(res => res.json())
    .then(data => data.forEach(stats => {
        if (stats) {
            updateMonitor(stats);
            updateDropdown(stats.website);
        }
    }));

socket.on('attack_update', (data) => {
    if (data.stats) {
        updateMonitor(data.stats);
        if (data.stats.status === 'Under Attack') {
            const hex = data.hex_dump || "NO_DATA";
            logMessage(`[${data.attack_type}] PAYLOAD_INBOUND: ${hex}`, 'info');

            // Periodically log alerts for high traffic
            if (data.stats.current_apm > 500 && Math.random() > 0.95) {
                logMessage(`ALERT: High packet density on ${data.website} (${data.stats.current_apm} APM)`, 'warn');
            }
        }
    }
});

function updateDropdown(url) {
    const select = document.getElementById('attackTargetInput');
    for (let i = 0; i < select.options.length; i++) {
        if (select.options[i].value === url) return;
    }
    const option = document.createElement('option');
    option.value = url;
    option.text = url;
    select.add(option);
}

function startAttack() {
    const url = document.getElementById('attackTargetInput').value;
    const rate = document.getElementById('rateInput').value;
    if (!url) return logMessage('ERROR: NO TARGET SELECTED', 'warn');

    fetch('/start_attack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url, rate: parseInt(rate) })
    })
        .then(res => res.json())
        .then(data => {
            if (data.error) logMessage('INITIATION FAILURE: ' + data.error, 'warn');
            else logMessage(`PROTOCOL INITIATED: Flooding ${url} @ ${rate} RPS`, 'info');
        });
}

function stopAttack() {
    const url = document.getElementById('attackTargetInput').value;
    if (!url) return;

    fetch('/stop_attack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url })
    })
        .then(res => res.json())
        .then(data => {
            if (data.error) logMessage('CEASE FIRE FAILURE: ' + data.error, 'warn');
            else logMessage(`CEASE FIRE: Simulation stopped for ${url}`, 'info');
        });
}

function addWebsite() {
    const url = document.getElementById('urlInput').value.trim();
    if (!url) return;

    fetch('/add_website', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url })
    })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                logMessage(`NEW TARGET ACQUIRED: ${url}`, 'info');
                document.getElementById('urlInput').value = '';
                updateDropdown(url);
                fetch('/all_stats').then(r => r.json()).then(d => d.forEach(s => s && updateMonitor(s)));
            } else {
                logMessage('ADD FAILURE: ' + data.error, 'warn');
            }
        });
}

function updateMonitor(stats) {
    const id = btoa(stats.website).replace(/=/g, '');

    if (!monitors[stats.website]) {
        createMonitorCard(stats, id);
        monitors[stats.website] = true;
        updateDropdown(stats.website);
    }

    const card = document.getElementById(`card-${id}`);
    const badge = document.getElementById(`status-${id}`);

    document.getElementById(`total-${id}`).innerText = stats.total_attacks.toLocaleString();
    document.getElementById(`apm-${id}`).innerText = stats.current_apm.toLocaleString();

    if (stats.status === 'Under Attack') {
        card.classList.add('critical');
        badge.className = 'badge badge-alert';
        badge.innerText = 'CRITICAL';
    } else {
        card.classList.remove('critical');
        badge.className = 'badge badge-ok';
        badge.innerText = 'SECURE';
    }

    if (charts[id]) {
        const data = stats.apm_history.map(h => h.attacks);
        charts[id].data.datasets[0].data = data;
        charts[id].data.datasets[0].borderColor = stats.status === 'Under Attack' ? '#ff003c' : '#00ff41';
        charts[id].update();
    }
}

function createMonitorCard(stats, id) {
    const html = `
        <div class="monitor-card" id="card-${id}">
            <div class="panel-header">
                <span class="text-truncate" style="max-width: 200px;">${stats.website}</span>
                <span id="status-${id}" class="badge badge-ok">SECURE</span>
            </div>
            <div class="panel-content">
                <div style="display: flex; justify-content: space-between; margin-bottom: 10px;">
                    <div>
                        <div style="font-size: 0.7em; color: #888;">PACKETS</div>
                        <div id="total-${id}" style="font-size: 1.2em;">0</div>
                    </div>
                    <div>
                        <div style="font-size: 0.7em; color: #888;">APM</div>
                        <div id="apm-${id}" style="font-size: 1.2em;">0</div>
                    </div>
                </div>
                <div style="height: 100px;">
                    <canvas id="chart-${id}"></canvas>
                </div>
            </div>
        </div>
    `;
    document.getElementById('monitor-grid').insertAdjacentHTML('beforeend', html);

    const ctx = document.getElementById(`chart-${id}`).getContext('2d');
    charts[id] = new Chart(ctx, {
        type: 'line',
        data: {
            labels: Array(60).fill(''),
            datasets: [{
                data: Array(60).fill(0),
                borderColor: '#00ff41',
                borderWidth: 1,
                pointRadius: 0,
                tension: 0.3,
                fill: true,
                backgroundColor: 'rgba(0, 255, 65, 0.05)'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { display: false },
                y: { display: true, grid: { color: 'rgba(0, 255, 65, 0.05)' }, ticks: { display: false } }
            },
            animation: false
        }
    });
}

// Matrix Background Effect
const canvas = document.getElementById('matrix-bg');
const ctx = canvas.getContext('2d');
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789@#$%^&*()*&^%";
const fontSize = 14;
const columns = canvas.width / fontSize;
const drops = Array(Math.floor(columns)).fill(1);
function drawMatrix() {
    ctx.fillStyle = "rgba(0, 0, 0, 0.05)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0F0";
    ctx.font = fontSize + "px monospace";
    for (let i = 0; i < drops.length; i++) {
        const text = letters.charAt(Math.floor(Math.random() * letters.length));
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) drops[i] = 0;
        drops[i]++;
    }
}
setInterval(drawMatrix, 33);
window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
});
