import { RocketClient } from './rocket-client.js';
import { audio } from './audio.js';

const ONE = 10n ** 18n;
const fmtPyr = (wei, dp = 2) => {
    const n = Number(wei / 10n ** 12n) / 1e6;
    return n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: dp });
};
const metres = (wei) => Number(wei / 10n ** 14n) / 1e4; // wei-metres → metres (float)
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);

const MILESTONES = [
    [0, 'on the launch pad'],
    [100, 'first chest altitude'],
    [330, 'passing the Eiffel Tower'],
    [828, 'above the Burj Khalifa'],
    [3776, 'higher than Mt. Fuji'],
    [8849, 'above Everest 🏔'],
    [11000, 'airliner cruising altitude ✈️'],
    [20000, 'into the stratosphere'],
    [39000, 'Baumgartner jump height'],
    [80000, 'mesosphere — almost there'],
    [100000, '🚀 KÁRMÁN LINE — THIS IS SPACE'],
    [400000, 'ISS orbit altitude 🛰'],
    [1000000, 'deep space — keep burning'],
];

// ── Chain wiring ────────────────────────────────────────────────
const client = new RocketClient();
let chain = { altitude: 0n, nextChest: 100n * ONE, chestPool: 0n, totalBurned: 0n, boostCount: 0n, chestCount: 0n };
let haveState = false;
let feedLive = false; // true after the first event backfill — only then do blips play
const seenEvents = new Set();
const $ = (id) => document.getElementById(id);

function renderStats() {
    $('burned').textContent = fmtPyr(chain.totalBurned) + ' PYR';
    $('chestPool').textContent = fmtPyr(chain.chestPool) + ' PYR';
    $('boosts').textContent = chain.boostCount.toString();
    const toChest = metres(chain.nextChest) - metres(chain.altitude);
    $('chestIn').textContent = Math.max(0, Math.ceil(toChest)).toLocaleString('en-US') + ' m';
}

function addFeed(html, cls = '') {
    const div = document.createElement('div');
    div.className = 'evt ' + cls;
    div.innerHTML = html;
    const feed = $('feed');
    feed.prepend(div);
    while (feed.children.length > 8) feed.lastChild.remove();
}

async function pollState() {
    try {
        chain = await client.getState();
        haveState = true;
        renderStats();
    } catch (_) { /* keep last state */ }
}

async function pollEvents() {
    try {
        const events = await client.getRecentEvents();
        for (const e of events.slice(-30)) {
            const key = `${e.block}-${e.type}-${e.pilot}-${e.type === 'boost' ? e.altitude : e.reward}`;
            if (seenEvents.has(key)) continue;
            seenEvents.add(key);
            if (e.type === 'boost') {
                addFeed(`<b>${short(e.pilot)}</b> burned <b>${fmtPyr(e.amount)} PYR</b> → ${Math.floor(metres(e.altitude)).toLocaleString('en-US')} m`);
                if (feedLive) audio.blip();
            } else {
                addFeed(`🎁 <b>${short(e.pilot)}</b> cracked the ${Math.floor(metres(e.chestAt)).toLocaleString('en-US')} m chest — <b>+${fmtPyr(e.reward)} PYR</b>`, 'chest');
                scene.celebrate();
                if (feedLive) audio.chest();
            }
        }
        feedLive = true;
    } catch (_) {}
}

// ── Wallet UI ───────────────────────────────────────────────────
client.on('connected', ({ address }) => {
    $('addr').textContent = short(address);
    $('connectRow').style.display = 'none';
    $('boostRow').style.display = 'flex';
    $('quick').style.display = 'flex';
});
client.on('balanceUpdated', (bal) => { $('bal').textContent = fmtPyr(bal) + ' PYR'; });
client.on('status', (msg) => { setStatus(msg); });
client.on('error', (msg) => { setStatus(msg, 'err'); $('boostBtn').disabled = false; });
client.on('boosted', ({ amountWei, explorer }) => {
    const link = explorer === '#' ? '' : ` · <a href="${explorer}" target="_blank" rel="noopener">tx</a>`;
    setStatus(`+${fmtPyr(amountWei)} m of thrust delivered${link}`, 'ok');
    $('boostBtn').disabled = false;
    scene.ignite(Number(amountWei / ONE));
    pollState(); pollEvents();
});

function setStatus(msg, cls = '') {
    const el = $('status');
    el.className = cls;
    el.innerHTML = msg;
}

$('connectBtn').addEventListener('click', () => client.connect());
$('boostBtn').addEventListener('click', async () => {
    const val = parseFloat($('amount').value);
    if (!val || val <= 0) { setStatus('Enter an amount of PYR', 'err'); return; }
    $('boostBtn').disabled = true;
    const wei = BigInt(Math.round(val * 1e6)) * 10n ** 12n;
    await client.boost(wei);
});
document.querySelectorAll('#quick [data-add]').forEach(b =>
    b.addEventListener('click', () => {
        $('amount').value = String((parseFloat($('amount').value) || 0) + Number(b.dataset.add));
    }));
$('maxBtn').addEventListener('click', () => {
    $('amount').value = String(Math.floor(Number(client.balance / 10n ** 14n) / 1e4));
});

window.__audio = audio; // debug handle
const muteBtn = $('muteBtn');
muteBtn.textContent = audio.muted ? '🔇' : '🔊';
muteBtn.addEventListener('click', () => {
    audio.init();
    audio.setMuted(!audio.muted);
    muteBtn.textContent = audio.muted ? '🔇' : '🔊';
});

// ── Scene ───────────────────────────────────────────────────────
const scene = (() => {
    const canvas = $('sky');
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1;
    const PPM = 3; // pixels per metre
    let dispAlt = 0;          // animated altitude (metres)
    let flame = 0;            // 0..1 extra flame from a recent boost
    let shake = 0;
    let fireworks = [];
    const particles = [];

    const stars = Array.from({ length: 220 }, (_, i) => ({
        x: Math.random(), y: Math.random(),
        depth: 0.05 + (i % 3) * 0.25 + Math.random() * 0.1,
        r: 0.4 + Math.random() * 1.3,
        tw: Math.random() * Math.PI * 2,
    }));

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = window.innerWidth; H = window.innerHeight;
        canvas.width = W * dpr; canvas.height = H * dpr;
        canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    const rocketX = () => W / 2;
    const rocketY = () => H * 0.60;
    // world altitude (m) → screen y
    const yOf = (alt) => rocketY() + (dispAlt - alt) * PPM;

    function drawRocket(t) {
        const x = rocketX() + (Math.random() - 0.5) * shake * 6;
        const y = rocketY() + (Math.random() - 0.5) * shake * 4;
        ctx.save();
        ctx.translate(x, y);

        // flame
        const f = 0.55 + flame * 1.6 + Math.sin(t / 55) * 0.12;
        const fg = ctx.createLinearGradient(0, 26, 0, 26 + 60 * f);
        fg.addColorStop(0, '#fff7d6');
        fg.addColorStop(0.35, '#ffc531');
        fg.addColorStop(1, 'rgba(255,80,20,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-8, 26);
        ctx.quadraticCurveTo(0, 26 + 74 * f, 8, 26);
        ctx.closePath();
        ctx.fill();

        // body
        const bg = ctx.createLinearGradient(-13, 0, 13, 0);
        bg.addColorStop(0, '#9aa7c9'); bg.addColorStop(0.5, '#f2f5ff'); bg.addColorStop(1, '#7d89ad');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(0, -46);
        ctx.quadraticCurveTo(15, -18, 13, 16);
        ctx.lineTo(-13, 16);
        ctx.quadraticCurveTo(-15, -18, 0, -46);
        ctx.closePath();
        ctx.fill();

        // nose cone
        ctx.fillStyle = '#ff8a2a';
        ctx.beginPath();
        ctx.moveTo(0, -46);
        ctx.quadraticCurveTo(10, -34, 11, -24);
        ctx.quadraticCurveTo(0, -30, -11, -24);
        ctx.quadraticCurveTo(-10, -34, 0, -46);
        ctx.fill();

        // window
        ctx.fillStyle = '#12203f';
        ctx.beginPath(); ctx.arc(0, -8, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffc531'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, -8, 7, 0, Math.PI * 2); ctx.stroke();

        // fins
        ctx.fillStyle = '#ff8a2a';
        ctx.beginPath(); ctx.moveTo(13, 2); ctx.quadraticCurveTo(26, 16, 22, 28); ctx.lineTo(12, 16); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-13, 2); ctx.quadraticCurveTo(-26, 16, -22, 28); ctx.lineTo(-12, 16); ctx.closePath(); ctx.fill();

        // exhaust base
        ctx.fillStyle = '#525d7a';
        ctx.fillRect(-9, 16, 18, 10);
        ctx.restore();
    }

    function drawChest(alt, t) {
        const y = yOf(alt);
        if (y < -80 || y > H + 80) return;
        const x = rocketX();
        const bob = Math.sin(t / 400 + alt) * 4;
        ctx.save();
        ctx.translate(x, y + bob);
        ctx.shadowColor = 'rgba(255,197,49,.8)'; ctx.shadowBlur = 18;
        ctx.font = '30px serif'; ctx.textAlign = 'center';
        ctx.fillText('🎁', 0, 10);
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,197,49,.85)';
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillText(`${Math.round(alt).toLocaleString('en-US')} m — ${fmtPyr(chain.chestPool)} PYR`, 0, 32);
        // dashed line
        ctx.strokeStyle = 'rgba(255,197,49,.25)';
        ctx.setLineDash([6, 8]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-W, -2 - bob + 0); ctx.lineTo(W, -2); ctx.stroke();
        ctx.restore();
    }

    function drawMilestones() {
        ctx.save();
        ctx.font = '11px ui-monospace, monospace';
        for (const [alt, label] of MILESTONES) {
            if (alt === 0) continue;
            const y = yOf(alt);
            if (y < -40 || y > H + 40) continue;
            ctx.strokeStyle = 'rgba(122,162,255,.18)';
            ctx.setLineDash([2, 10]); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
            ctx.fillStyle = 'rgba(122,162,255,.6)';
            ctx.textAlign = 'left';
            ctx.fillText(`${alt.toLocaleString('en-US')} m · ${label}`, 12, y - 6);
        }
        ctx.restore();
    }

    function drawGround() {
        const y = yOf(0);
        if (y > H + 60 || y < -10) return;
        const g = ctx.createLinearGradient(0, y, 0, y + 120);
        g.addColorStop(0, '#1b2440'); g.addColorStop(1, '#04060f');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, W, Math.max(0, H - y));
        ctx.fillStyle = '#2c3960';
        ctx.fillRect(rocketX() - 46, y - 6, 92, 6); // launch pad
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillStyle = 'rgba(139,147,184,.8)';
        ctx.textAlign = 'center';
        ctx.fillText('ELYSIUM LAUNCH PAD · 0 m', rocketX(), y + 22);
    }

    function frame(t) {
        ctx.clearRect(0, 0, W, H);

        // ease displayed altitude toward chain altitude
        const target = haveState ? metres(chain.altitude) : 0;
        const prev = dispAlt;
        dispAlt += (target - dispAlt) * 0.03;
        const climbing = dispAlt - prev; // px motion source

        // sky glow near the ground, black in space
        const atmos = Math.max(0, 1 - dispAlt / 18000);
        if (atmos > 0.01) {
            const g = ctx.createLinearGradient(0, 0, 0, H);
            g.addColorStop(0, 'rgba(8,12,30,0)');
            g.addColorStop(1, `rgba(24,42,92,${0.35 * atmos})`);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
        }

        // stars (parallax loop)
        for (const s of stars) {
            const sy = ((s.y * H + dispAlt * PPM * s.depth) % (H + 20)) - 10;
            const a = 0.35 + 0.5 * Math.abs(Math.sin(t / 900 + s.tw));
            ctx.fillStyle = `rgba(220,230,255,${a})`;
            ctx.fillRect(s.x * W, sy, s.r, s.r);
        }

        drawGround();
        drawMilestones();
        drawChest(metres(chain.nextChest), t);

        // exhaust particles while climbing or after boost
        if (flame > 0.03 || climbing > 0.02) {
            for (let i = 0; i < (flame > 0.1 ? 4 : 1); i++) {
                particles.push({
                    x: rocketX() + (Math.random() - 0.5) * 10,
                    y: rocketY() + 30, vx: (Math.random() - 0.5) * 0.7,
                    vy: 1.5 + Math.random() * 2.5, life: 1,
                });
            }
        }
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx; p.y += p.vy; p.life -= 0.015;
            if (p.life <= 0 || p.y > H + 10) { particles.splice(i, 1); continue; }
            ctx.fillStyle = `rgba(255,${140 + p.life * 100},40,${p.life * 0.6})`;
            ctx.beginPath(); ctx.arc(p.x, p.y, 1.5 + (1 - p.life) * 2.5, 0, Math.PI * 2); ctx.fill();
        }

        // chest fireworks
        for (let i = fireworks.length - 1; i >= 0; i--) {
            const fw = fireworks[i];
            fw.x += fw.vx; fw.y += fw.vy; fw.vy += 0.03; fw.life -= 0.012;
            if (fw.life <= 0) { fireworks.splice(i, 1); continue; }
            ctx.fillStyle = `rgba(255,197,49,${fw.life})`;
            ctx.fillRect(fw.x, fw.y, 2.5, 2.5);
        }

        drawRocket(t);

        flame = Math.max(0, flame - 0.006);
        shake = Math.max(0, shake - 0.02);
        audio.setThrust(flame + Math.min(0.35, climbing * 3));

        // HUD altitude
        $('altValue').innerHTML = Math.floor(dispAlt).toLocaleString('en-US') + ' <small>m</small>';
        let label = '';
        for (const [alt, text] of MILESTONES) if (dispAlt >= alt) label = text;
        $('milestone').textContent = label;

        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    return {
        ignite(pyrAmount) {
            flame = Math.min(1, 0.4 + pyrAmount / 200);
            shake = 1;
            audio.ignite(flame);
        },
        celebrate() {
            for (let i = 0; i < 90; i++) {
                const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 3;
                fireworks.push({ x: rocketX(), y: rocketY() - 120, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 1 });
            }
        },
    };
})();

// ── Boot ────────────────────────────────────────────────────────
if (client.cfg.ROCKET_ADDRESS === '0x0000000000000000000000000000000000000000') {
    setStatus('🚀 T-minus soon — the rocket contract is not live on Elysium yet. Follow @VulcanForged for launch.', '');
    $('connectBtn').disabled = true;
} else {
    pollState(); pollEvents();
    setInterval(pollState, 4000);
    setInterval(pollEvents, 6000);
}
