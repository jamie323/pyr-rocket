// ─── audio.js ──────────────────────────────────────────────────────
// All sound is synthesized with WebAudio — no asset files.
// Browsers block audio until a user gesture, so init() hooks the first
// pointerdown/keydown. Mute state persists in localStorage.
// ────────────────────────────────────────────────────────────────────

class RocketAudio {
    constructor() {
        this.ctx = null;
        this.master = null;
        this.musicGain = null;
        this.thrustGain = null;
        this.muted = localStorage.getItem('rocket_muted') === '1';
        this._started = false;
        this._musicTimer = null;
        const unlock = () => { this.init(); };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
    }

    init() {
        if (this._started) return;
        this._started = true;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.ctx.destination);
        this._startEngine();
        this._startMusic();
    }

    setMuted(m) {
        this.muted = m;
        localStorage.setItem('rocket_muted', m ? '1' : '0');
        if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
    }

    // ── Engine rumble: looped noise through a lowpass, gain = thrust ──
    _noiseBuffer(seconds = 2) {
        const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return buf;
    }

    _startEngine() {
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer();
        src.loop = true;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 0.7;
        this.thrustGain = this.ctx.createGain();
        this.thrustGain.gain.value = 0;
        src.connect(lp).connect(this.thrustGain).connect(this.master);
        src.start();
    }

    /** thrust 0..1 — called every frame from the scene loop */
    setThrust(t) {
        if (!this.thrustGain) return;
        this.thrustGain.gain.setTargetAtTime(Math.min(1, t) * 0.22, this.ctx.currentTime, 0.08);
    }

    // ── One-shots ────────────────────────────────────────────────
    _env(node, t0, peak, attack, decay) {
        node.gain.setValueAtTime(0.0001, t0);
        node.gain.exponentialRampToValueAtTime(peak, t0 + attack);
        node.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    }

    /** Ignition: noise whoosh with rising filter + sub-bass drop */
    ignite(strength = 0.6) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        const s = Math.min(1, strength);

        const noise = this.ctx.createBufferSource();
        noise.buffer = this._noiseBuffer(1.5);
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.Q.value = 0.8;
        bp.frequency.setValueAtTime(120, t);
        bp.frequency.exponentialRampToValueAtTime(900 + 600 * s, t + 0.5);
        const g = this.ctx.createGain();
        this._env(g, t, 0.35 + 0.25 * s, 0.06, 1.1);
        noise.connect(bp).connect(g).connect(this.master);
        noise.start(t); noise.stop(t + 1.4);

        const sub = this.ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(95, t);
        sub.frequency.exponentialRampToValueAtTime(38, t + 0.7);
        const sg = this.ctx.createGain();
        this._env(sg, t, 0.3 + 0.2 * s, 0.03, 0.75);
        sub.connect(sg).connect(this.master);
        sub.start(t); sub.stop(t + 0.9);
    }

    /** Chest opened: bright major arpeggio + sparkle */
    chest() {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
            const o = this.ctx.createOscillator();
            o.type = 'triangle'; o.frequency.value = f;
            const g = this.ctx.createGain();
            this._env(g, t + i * 0.09, 0.22, 0.015, 0.6);
            o.connect(g).connect(this.master);
            o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.7);
        });
        for (let i = 0; i < 10; i++) {
            const o = this.ctx.createOscillator();
            o.type = 'sine'; o.frequency.value = 1800 + Math.random() * 2600;
            const g = this.ctx.createGain();
            const st = t + 0.15 + Math.random() * 0.7;
            this._env(g, st, 0.05, 0.005, 0.25);
            o.connect(g).connect(this.master);
            o.start(st); o.stop(st + 0.3);
        }
    }

    /** Another pilot boosted: short soft blip */
    blip() {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(660, t);
        o.frequency.exponentialRampToValueAtTime(990, t + 0.08);
        const g = this.ctx.createGain();
        this._env(g, t, 0.08, 0.01, 0.18);
        o.connect(g).connect(this.master);
        o.start(t); o.stop(t + 0.25);
    }

    // ── Ambient music: slow evolving pad + sparse pluck melody ───
    _startMusic() {
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.0001;
        this.musicGain.gain.setTargetAtTime(0.09, this.ctx.currentTime + 0.5, 2);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 1400;
        this.musicGain.connect(lp).connect(this.master);

        // A-minor pentatonic-ish chords, one every 8 s
        const CHORDS = [
            [110.00, 164.81, 220.00, 329.63],  // A
            [87.31, 130.81, 174.61, 261.63],   // F
            [98.00, 146.83, 196.00, 293.66],   // G
            [82.41, 123.47, 164.81, 246.94],   // E
        ];
        const SCALE = [220, 246.94, 261.63, 329.63, 392, 440, 523.25];
        let bar = 0;

        const playBar = () => {
            if (!this.ctx) return;
            const t = this.ctx.currentTime + 0.05;
            const chord = CHORDS[bar % CHORDS.length];
            for (const f of chord) {
                for (const detune of [-4, 4]) {
                    const o = this.ctx.createOscillator();
                    o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = detune;
                    const g = this.ctx.createGain();
                    g.gain.setValueAtTime(0.0001, t);
                    g.gain.linearRampToValueAtTime(0.05, t + 2.5);
                    g.gain.linearRampToValueAtTime(0.0001, t + 8.4);
                    o.connect(g).connect(this.musicGain);
                    o.start(t); o.stop(t + 8.6);
                }
            }
            // sparse plucks
            for (let i = 0; i < 3; i++) {
                if (Math.random() < 0.4) continue;
                const st = t + 1 + Math.random() * 6;
                const o = this.ctx.createOscillator();
                o.type = 'sine';
                o.frequency.value = SCALE[Math.floor(Math.random() * SCALE.length)] * 2;
                const g = this.ctx.createGain();
                this._env(g, st, 0.12, 0.01, 1.4);
                o.connect(g).connect(this.musicGain);
                o.start(st); o.stop(st + 1.5);
            }
            bar++;
            this._musicTimer = setTimeout(playBar, 8000);
        };
        playBar();
    }
}

export const audio = new RocketAudio();
