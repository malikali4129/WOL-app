const express = require('express');
const dgram = require('dgram');
const path = require('path');
const os = require('os');

// Get local IP address of the server machine
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '0.0.0.0';
}

// Calculate broadcast IP from local IP (assumes /24 subnet)
function getBroadcastIP(localIP) {
    if (!localIP || localIP === '0.0.0.0') return '255.255.255.255';
    const parts = localIP.split('.');
    return parts[0] + '.' + parts[1] + '.' + parts[2] + '.255';
}

const localIP = getLocalIP();
const broadcastIP = getBroadcastIP(localIP);

console.log('[INFO] Local IP:', localIP, 'Broadcast IP:', broadcastIP);

// In-memory logs (last 50 entries)
let logs = [];

// Wake-on-LAN magic packet sender
function sendMagicPacket(macAddress, targetIP, port = 9, callback) {
    const macClean = macAddress.replace(/[:-]/g, '').toUpperCase();
    if (macClean.length !== 12) {
        return callback(new Error('Invalid MAC address: ' + macAddress));
    }

    // Use broadcast IP if not specified
    const sendToIP = targetIP || broadcastIP;

    const timestamp = new Date().toISOString();
    logs.push({ time: timestamp, type: 'info', msg: 'WOL: Sending to ' + macAddress + ' @ ' + sendToIP });

    console.log('[WOL] Sending magic packet to MAC=' + macAddress + ' IP=' + sendToIP + ' port=' + port);

    // Create magic packet: 6 bytes of 0xFF followed by MAC repeated 16 times
    const buffer = Buffer.alloc(102);
    for (let i = 0; i < 6; i++) {
        buffer[i] = 0xFF;
    }
    for (let i = 1; i <= 16; i++) {
        for (let j = 0; j < 6; j++) {
            const byteStr = macClean.substring(j * 2, j * 2 + 2);
            buffer[i * 6 + j] = parseInt(byteStr, 16);
        }
    }

    console.log('[WOL] Packet buffer created, bytes:', buffer.slice(0, 18).toString('hex'));

    const client = dgram.createSocket('udp4');
    client.on('error', (err) => {
        console.error('[WOL] Socket error:', err.message);
        logs.push({ time: new Date().toISOString(), type: 'error', msg: 'Socket: ' + err.message });
        client.close();
        callback(err);
    });
    client.bind(() => {
        client.setBroadcast(true);
        console.log('[WOL] Socket bound, sending to', sendToIP + ':' + port);
        client.send(buffer, 0, buffer.length, port, sendToIP, (err) => {
            if (err) {
                console.error('[WOL] Send error:', err.message);
                logs.push({ time: new Date().toISOString(), type: 'error', msg: 'Send: ' + err.message });
            } else {
                console.log('[WOL] Packet sent successfully');
                logs.push({ time: new Date().toISOString(), type: 'info', msg: 'Packet sent OK' });
            }
            client.close();
            callback(err);
        });
    });
}

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Store configured PCs
let pcs = [
    { name: 'Desktop PC', mac: 'AA:BB:CC:DD:EE:FF', ip: '192.168.1.255' }
];

// API: Get all PCs
app.get('/api/pcs', (req, res) => {
    res.json(pcs);
});

// API: Add a new PC
app.post('/api/pcs', (req, res) => {
    const { name, mac, ip } = req.body;
    if (!name || !mac) {
        return res.status(400).json({ error: 'Name and MAC address are required' });
    }
    pcs.push({ name, mac, ip: ip || '255.255.255.255' });
    res.json({ success: true, pcs });
});

// API: Remove a PC
app.delete('/api/pcs/:index', (req, res) => {
    const index = parseInt(req.params.index);
    if (index >= 0 && index < pcs.length) {
        pcs.splice(index, 1);
        res.json({ success: true, pcs });
    } else {
        res.status(400).json({ error: 'Invalid index' });
    }
});

// API: Wake a specific PC
app.post('/api/wake/:index', (req, res) => {
    const index = parseInt(req.params.index);
    if (index < 0 || index >= pcs.length) {
        return res.status(400).json({ error: 'Invalid PC index' });
    }

    const pc = pcs[index];
    // Use the configured IP or fall back to auto-detected broadcast IP
    const targetIP = pc.ip && pc.ip !== '255.255.255.255' ? pc.ip : broadcastIP;
    console.log('[API] Wake request for:', pc.name, pc.mac, targetIP);

    sendMagicPacket(pc.mac, targetIP, 9, (error) => {
        if (error) {
            console.error('[API] Wake error:', error.message);
            return res.status(500).json({ error: error.message });
        }
        console.log('[API] Success, woke:', pc.name);
        res.json({ success: true, message: 'Wake signal sent to ' + pc.name });
    });
});

// Serve frontend
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// API: Get logs
app.get('/api/logs', (req, res) => {
    res.json(logs.slice(-50));
});

// API: Get network info
app.get('/api/network', (req, res) => {
    res.json({ localIP, broadcastIP });
});

app.listen(PORT, () => {
    console.log(`Wake-on-LAN app running at http://localhost:${PORT}`);
});