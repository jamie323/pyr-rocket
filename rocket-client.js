// ─── RocketClient ──────────────────────────────────────────────────
// Zero-dependency browser client for the RocketClimb contract.
// Reads go through the public RPC (site works with no wallet installed);
// writes go through window.ethereum (MetaMask etc.).
//
// Emits via .on(name, cb):
//   connected, balanceUpdated, status, boosted, error
// ────────────────────────────────────────────────────────────────────

const CONFIG = {
    CHAIN_ID_HEX:   '0x53b',                                        // 1339 = Elysium
    CHAIN_NAME:     'Elysium',
    RPC_URL:        'https://rpc.elysiumchain.tech/',
    EXPLORER_TX:    'https://explorer.elysiumchain.tech/tx/',
    NATIVE_SYMBOL:  'ELY',
    TOKEN_ADDRESS:  '0xa801b1A7846156d4C81bD188F96bfcb621517611',    // PYR on Elysium
    ROCKET_ADDRESS: '0x0000000000000000000000000000000000000000',    // ← set after deploy
};

// Local dev override: ?rpc=http://127.0.0.1:8545&rocket=0x..&token=0x..&chain=0x7a69
{
    const q = new URLSearchParams(location.search);
    if (q.get('rpc'))    { CONFIG.RPC_URL = q.get('rpc'); CONFIG.EXPLORER_TX = '#'; }
    if (q.get('rocket')) CONFIG.ROCKET_ADDRESS = q.get('rocket');
    if (q.get('token'))  CONFIG.TOKEN_ADDRESS = q.get('token');
    if (q.get('chain'))  CONFIG.CHAIN_ID_HEX = q.get('chain');
}

// Verified with scripts/selectors.cjs
const SEL = {
    boost:     '0x1b55d19e',  // boost(uint256)
    getState:  '0x1865c57d',  // getState()
    approve:   '0x095ea7b3',  // approve(address,uint256)
    balanceOf: '0x70a08231',  // balanceOf(address)
    allowance: '0xdd62ed3e',  // allowance(address,address)
};
const TOPIC = {
    boosted:     '0x6efdf34802deef05b12340fb892f0bd30dcfbd078d3c8063cd32e5e137ee7997',
    chestOpened: '0xe798b594e46c7900cbf0271189eb61ff89b8e6fe9376cb9741b722dff56f8b4b',
};

const word = (hex, i) => BigInt('0x' + hex.replace(/^0x/, '').slice(i * 64, (i + 1) * 64));
const addrWord = (hex, i) => '0x' + hex.replace(/^0x/, '').slice(i * 64 + 24, (i + 1) * 64);

export class RocketClient {
    constructor() {
        this.cfg = CONFIG;
        this.connected = false;
        this.address = null;
        this.balance = 0n;
        this._listeners = {};
        this._rpcId = 1;
    }

    on(event, cb) { (this._listeners[event] ||= []).push(cb); }
    _emit(event, data) { (this._listeners[event] || []).forEach(cb => cb(data)); }

    // ── Raw JSON-RPC over fetch (read path, walletless) ──────────
    async rpc(method, params) {
        const res = await fetch(this.cfg.RPC_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: this._rpcId++, method, params }),
        });
        const json = await res.json();
        if (json.error) throw new Error(json.error.message);
        return json.result;
    }

    // ── Rocket state (no wallet needed) ──────────────────────────
    async getState() {
        const res = await this.rpc('eth_call', [{ to: this.cfg.ROCKET_ADDRESS, data: SEL.getState }, 'latest']);
        return {
            altitude:     word(res, 0),
            nextChest:    word(res, 1),
            chestPool:    word(res, 2),
            totalBurned:  word(res, 3),
            boostCount:   word(res, 4),
            chestCount:   word(res, 5),
            lastBooster:  addrWord(res, 6),
        };
    }

    async getRecentEvents(lookbackBlocks = 20000) {
        const latest = BigInt(await this.rpc('eth_blockNumber', []));
        const from = latest > BigInt(lookbackBlocks) ? latest - BigInt(lookbackBlocks) : 0n;
        const logs = await this.rpc('eth_getLogs', [{
            address: this.cfg.ROCKET_ADDRESS,
            fromBlock: '0x' + from.toString(16),
            toBlock: 'latest',
            topics: [[TOPIC.boosted, TOPIC.chestOpened]],
        }]);
        return logs.map(l => {
            const pilot = '0x' + l.topics[1].slice(26);
            if (l.topics[0] === TOPIC.boosted) {
                return { type: 'boost', pilot, amount: word(l.data, 0), altitude: word(l.data, 1), block: BigInt(l.blockNumber) };
            }
            return { type: 'chest', pilot, chestAt: word(l.data, 0), reward: word(l.data, 1), block: BigInt(l.blockNumber) };
        });
    }

    // ── Wallet ───────────────────────────────────────────────────
    async connect() {
        if (!window.ethereum) {
            this._emit('error', 'No wallet detected — install MetaMask to boost the rocket');
            return false;
        }
        try {
            const accs = await window.ethereum.request({ method: 'eth_requestAccounts' });
            if (!accs?.length) { this._emit('error', 'No accounts'); return false; }
            this.address = accs[0];
            this.connected = true;
            await this.ensureChain();
            await this.refreshBalance();
            window.ethereum.on('accountsChanged', (a) => {
                this.address = a[0] || null;
                this.connected = !!this.address;
                if (this.connected) this.refreshBalance();
            });
            this._emit('connected', { address: this.address, balance: this.balance });
            return true;
        } catch (e) {
            this._emit('error', e.message || 'Connection failed');
            return false;
        }
    }

    async ensureChain() {
        try {
            await window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: this.cfg.CHAIN_ID_HEX }],
            });
            return true;
        } catch (e) {
            if (e.code === 4902) {
                try {
                    await window.ethereum.request({
                        method: 'wallet_addEthereumChain',
                        params: [{
                            chainId: this.cfg.CHAIN_ID_HEX,
                            chainName: this.cfg.CHAIN_NAME,
                            rpcUrls: [this.cfg.RPC_URL],
                            nativeCurrency: { name: this.cfg.NATIVE_SYMBOL, symbol: this.cfg.NATIVE_SYMBOL, decimals: 18 },
                        }],
                    });
                    return true;
                } catch (_) { return false; }
            }
            return false;
        }
    }

    async refreshBalance() {
        if (!this.address) return 0n;
        try {
            const data = SEL.balanceOf + this.address.slice(2).padStart(64, '0');
            const res = await this.rpc('eth_call', [{ to: this.cfg.TOKEN_ADDRESS, data }, 'latest']);
            this.balance = BigInt(res);
            this._emit('balanceUpdated', this.balance);
            return this.balance;
        } catch (_) { return 0n; }
    }

    async allowance() {
        const data = SEL.allowance
            + this.address.slice(2).padStart(64, '0')
            + this.cfg.ROCKET_ADDRESS.slice(2).padStart(64, '0');
        const res = await this.rpc('eth_call', [{ to: this.cfg.TOKEN_ADDRESS, data }, 'latest']);
        return BigInt(res);
    }

    async waitReceipt(txHash, { timeoutMs = 90000, intervalMs = 2000 } = {}) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            try {
                const r = await this.rpc('eth_getTransactionReceipt', [txHash]);
                if (r && r.blockNumber) return r;
            } catch (_) {}
            await new Promise(res => setTimeout(res, intervalMs));
        }
        return null;
    }

    explorerTx(hash) { return this.cfg.EXPLORER_TX + hash; }

    // ── boost(amountWei): approve if needed, then boost ──────────
    async boost(amountWei) {
        if (!this.connected) { this._emit('error', 'Connect a wallet first'); return null; }
        if (!(await this.ensureChain())) { this._emit('error', `Switch to ${this.cfg.CHAIN_NAME}`); return null; }
        if (amountWei > this.balance) { this._emit('error', 'Not enough PYR'); return null; }

        try {
            if ((await this.allowance()) < amountWei) {
                this._emit('status', 'Approving PYR…');
                const approveData = SEL.approve
                    + this.cfg.ROCKET_ADDRESS.slice(2).padStart(64, '0')
                    + amountWei.toString(16).padStart(64, '0');
                const approveTx = await window.ethereum.request({
                    method: 'eth_sendTransaction',
                    params: [{ from: this.address, to: this.cfg.TOKEN_ADDRESS, data: approveData }],
                });
                this._emit('status', 'Waiting for approval…');
                const r1 = await this.waitReceipt(approveTx);
                if (!r1) { this._emit('error', 'Approval timed out'); return null; }
                if (r1.status !== '0x1') { this._emit('error', 'Approval reverted'); return null; }
            }

            this._emit('status', 'Igniting boosters…');
            const boostData = SEL.boost + amountWei.toString(16).padStart(64, '0');
            const txHash = await window.ethereum.request({
                method: 'eth_sendTransaction',
                params: [{ from: this.address, to: this.cfg.ROCKET_ADDRESS, data: boostData }],
            });
            this._emit('status', 'Boost in flight…');
            const r2 = await this.waitReceipt(txHash);
            if (!r2) { this._emit('error', 'Boost timed out'); return null; }
            if (r2.status !== '0x1') { this._emit('error', `Boost reverted (${this.explorerTx(txHash)})`); return null; }

            await this.refreshBalance();
            this._emit('boosted', { txHash, amountWei, explorer: this.explorerTx(txHash) });
            return txHash;
        } catch (e) {
            this._emit('error', e.message || 'Boost failed');
            return null;
        }
    }
}
