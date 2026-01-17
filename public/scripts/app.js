const ctx = document.getElementById("chart").getContext("2d");
const tooltip = document.getElementById("custom-tooltip");
// CAMBIATO: Ora punta allo stream btcusdt
const socket = new WebSocket("wss://stream.binance.com:9443/ws/btcusdt@trade");

const MAX_BUBBLES = 100; 
const COLLISION_ITERATIONS = 60; 

let isPaused = false;
let bubbleCounter = 0;
let player;
let topBuys = [];
let topSells = [];

// --- AUDIO ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playSound(freq, vol) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.1);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + 0.1);
}

const volumeSlider = document.getElementById('volume-slider');
volumeSlider?.addEventListener('input', (e) => player?.setVolume(e.target.value));

function onYouTubeIframeAPIReady() {
    player = new YT.Player('youtube-player', {
        videoId: 'sF80I-TQiW0', height: '1', width: '1',
        playerVars: { 'autoplay': 1, 'loop': 1, 'playlist': 'sF80I-TQiW0', 'controls': 0 },
        events: { 'onReady': (e) => e.target.setVolume(volumeSlider?.value || 25) }
    });
}

// --- NOTIFICHE ---
function showNotification(title, value, type) {
    let container = document.getElementById('notification-container');
    if (!container) return;
    const n = document.createElement('div');
    n.className = `notif notif-${type}`;
    n.innerHTML = `
        <div style="display:flex; flex-direction:column;">
            <span style="color: #64748b; font-size: 8px; font-weight:700; letter-spacing:1px;">${type === 'system' ? 'CLEANUP' : 'NEW RECORD'}</span>
            <span style="font-weight: 800; font-size:12px; color:#fff;">${title}</span>
        </div>
        <span style="margin-left:auto; font-weight:800; font-size:14px; color: ${type === 'sell' ? '#ef4444' : type === 'buy' ? '#22c55e' : '#3b82f6'}; text-shadow: 0 0 10px currentColor;">
            ${value}
        </span>
    `;
    container.appendChild(n);
    setTimeout(() => { n.style.opacity = '0'; setTimeout(() => n.remove(), 600); }, 4000);
}

// --- CHART CONFIG ---
const chart = new Chart(ctx, {
    type: "bubble",
    data: { datasets: [{ data: [], backgroundColor: [], borderColor: [], borderWidth: [] }] },
    options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: { 
            x: { display: false, min: -130, max: 130 }, 
            y: { display: false, min: -130, max: 130 } 
        },
        plugins: { legend: false, tooltip: { enabled: false } },
        onHover: (event, elements) => {
            if (elements.length > 0) {
                const p = chart.data.datasets[0].data[elements[0].index];
                tooltip.style.display = 'block';
                tooltip.style.left = (event.x + 20) + 'px';
                tooltip.style.top = (event.y + 20) + 'px';
                tooltip.innerHTML = `
                    <b>TX_${p.id_num}</b>
                    <div class="tooltip-row"><span>BTC:</span> <span>${p.btc.toFixed(4)}</span></div>
                    <div class="tooltip-row"><span>USDT:</span> <span>$${Math.floor(p.usd).toLocaleString()}</span></div>
                `;
            } else { tooltip.style.display = 'none'; }
        }
    }
});

// --- FISICA E COLLISIONI ---
function physicsStep() {
    if (isPaused) { requestAnimationFrame(physicsStep); return; }
    const ds = chart.data.datasets[0];
    const pts = ds.data;
    if (!chart.chartArea || pts.length === 0) { requestAnimationFrame(physicsStep); return; }

    const ratio = 260 / chart.chartArea.width; 
    const currentTopIds = [...topBuys, ...topSells].slice(0, 6).map(p => p.id_num);

    for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.isStatic) continue;

        const d = Math.sqrt(p.x * p.x + p.y * p.y) || 0.1;
        p.vx -= (p.x / d) * (0.08 + p.usd / 15000);
        p.vy -= (p.y / d) * (0.08 + p.usd / 15000);
        
        p.vx *= 0.82; p.vy *= 0.82;
        p.x += p.vx; p.y += p.vy;
        p.age++;

        // Gestione Animazione "Respiro"
        const isTop6 = currentTopIds.includes(p.id_num);
        if (p.isBreathing) {
            p.breathTimer += 0.05; 
            const breathIntensity = Math.sin(p.breathTimer * Math.PI); 
            
            if (p.breathTimer >= 1) {
                p.isBreathing = false;
                p.breathTimer = 0;
            }

            const color = isTop6 ? "255, 255, 255" : (p.isSell ? "239, 68, 68" : "34, 197, 94");
            ds.borderColor[i] = `rgba(${color}, ${0.8 * breathIntensity})`;
            ds.borderWidth[i] = 6 * breathIntensity;
        } else if (isTop6) {
            p.glowPhase = (p.glowPhase || 0) + 0.05; 
            const breath = (Math.sin(p.glowPhase) + 1) / 2; 
            ds.borderColor[i] = `rgba(255, 255, 255, ${0.2 + breath * 0.3})`;
            ds.borderWidth[i] = 2 + (breath * 3);
        } else {
            ds.borderColor[i] = 'rgba(0,0,0,0)';
            ds.borderWidth[i] = 0;
        }

        if (Math.abs(p.vx) < 0.01 && Math.abs(p.vy) < 0.01 && p.age > 100) p.isStatic = true;
    }

    const margin = 2 * ratio; 
    for (let iteration = 0; iteration < COLLISION_ITERATIONS; iteration++) {
        for (let a = 0; a < pts.length; a++) {
            for (let b = a + 1; b < pts.length; b++) {
                const p1 = pts[a]; const p2 = pts[b];
                const dx = p2.x - p1.x; const dy = p2.y - p1.y;
                const dist = Math.sqrt(dx * dx + dy * dy) || 0.1;
                const minDist = (p1.r + p2.r) * ratio + margin;

                if (dist < minDist) {
                    const overlap = (minDist - dist) / dist;
                    p1.x -= dx * overlap * 0.7; p1.y -= dy * overlap * 0.7;
                    p2.x += dx * overlap * 0.7; p2.y += dy * overlap * 0.7;
                    p1.isStatic = false; p2.isStatic = false;

                    if (overlap > 0.005) {
                        if (!p1.hasBreathed) { p1.isBreathing = true; p1.hasBreathed = true; p1.breathTimer = 0; }
                        if (!p2.hasBreathed) { p2.isBreathing = true; p2.hasBreathed = true; p2.breathTimer = 0; }
                    }
                }
            }
        }
    }
    updateLeaderboards(pts);
    chart.update("none");
    requestAnimationFrame(physicsStep);
}

socket.onmessage = event => {
    if (isPaused) return;
    const t = JSON.parse(event.data);
    const btcVal = parseFloat(t.q);
    const usdVal = btcVal * parseFloat(t.p);
    if (usdVal < 50) return; // Filtro leggermente più alto per USDT (molto frenetico)

    const ds = chart.data.datasets[0];
    bubbleCounter++;
    const isSell = t.m === true;
    const txId = bubbleCounter.toString().slice(-2).padStart(2, '0');
    
    const angle = Math.random() * Math.PI * 2;
    const spawnDist = 125;

    const newBubble = {
        x: Math.cos(angle) * spawnDist, y: Math.sin(angle) * spawnDist,
        r: Math.min(8 + Math.sqrt(usdVal) * 1.6, 60),
        vx: -Math.cos(angle) * 5, vy: -Math.sin(angle) * 5,
        usd: usdVal, btc: btcVal, age: 0, 
        id_num: txId, isSell: isSell, glowPhase: 0, isStatic: false,
        isBreathing: false, hasBreathed: false, breathTimer: 0
    };

    const list = isSell ? topSells : topBuys;
    if (list.length < 3 || usdVal > list[2]?.usd) {
        showNotification(`TX_${txId}`, `$${Math.floor(usdVal).toLocaleString()}`, isSell ? 'sell' : 'buy');
    }
    list.push(newBubble);
    list.sort((a, b) => b.usd - a.usd);
    if (list.length > 5) list.length = 5;

    if (ds.data.length > MAX_BUBBLES) {
        ds.data.shift(); ds.backgroundColor.shift(); ds.borderColor.shift(); ds.borderWidth.shift();
    }
    ds.data.push(newBubble);
    ds.backgroundColor.push(isSell ? 'rgba(239, 68, 68, 0.8)' : 'rgba(34, 197, 94, 0.8)');
    ds.borderColor.push('rgba(255,255,255,0)');
    ds.borderWidth.push(0);
    playSound(400, 0.003);
};

setInterval(() => {
    if (isPaused) return;
    const ds = chart.data.datasets[0];
    if (ds.data.length < 10) return;
    const avg = ds.data.reduce((acc, p) => acc + (p.usd || 0), 0) / ds.data.length;
    const oldLen = ds.data.length;
    const kept = [];
    ds.data.forEach((p, i) => { if (p.usd >= avg) kept.push(i); });
    ds.data = ds.data.filter((_, i) => kept.includes(i));
    ds.backgroundColor = ds.backgroundColor.filter((_, i) => kept.includes(i));
    ds.borderColor = ds.borderColor.filter((_, i) => kept.includes(i));
    ds.borderWidth = ds.borderWidth.filter((_, i) => kept.includes(i));
    if (oldLen !== ds.data.length) showNotification("CLEANUP", `REMOVED ${oldLen - ds.data.length}`, "system");
}, 30000);

function updateLeaderboards(pts) {
    const oldest = [...pts].sort((a, b) => b.age - a.age).slice(0, 3);
    document.getElementById('l-old').innerHTML = '<h2>LONGEST STANDING</h2>' + oldest.map((p, i) => `<div class="entry"><span>${i+1}. TX_${p.id_num}</span><span>${(p.age/60).toFixed(1)}s</span></div>`).join('');
    const hb = '<h2>TOP BUYS</h2>' + topBuys.slice(0, 3).map((p, i) => `<div class="entry"><span>${i+1}. TX_${p.id_num}</span><span style="color:#22c55e">$${Math.floor(p.usd).toLocaleString()}</span></div>`).join('');
    const hs = '<h2>TOP SELLS</h2>' + topSells.slice(0, 3).map((p, i) => `<div class="entry"><span>${i+1}. TX_${p.id_num}</span><span style="color:#ef4444">$${Math.floor(p.usd).toLocaleString()}</span></div>`).join('');
    document.getElementById('l-high').innerHTML = hb + '<div style="margin-top:15px"></div>' + hs;
}

window.addEventListener("keydown", e => {
    if (e.code === "Space") {
        e.preventDefault();
        isPaused = !isPaused;
        const tag = document.getElementById("status-tag");
        tag.className = isPaused ? "status-tag tag-paused" : "status-tag tag-live";
        document.getElementById("status-text").innerText = isPaused ? "PAUSED" : "LIVE";
    }
});

physicsStep();