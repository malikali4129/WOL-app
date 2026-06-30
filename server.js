const express = require('express');
const dgram = require('dgram');
const path = require('path');

// In-memory logs (last 50 entries)
let logs = [];

// Wake-on-LAN magic packet sender
function sendMagicPacket(macAddress, broadcastIP, port = 9, callback) {
    const macClean = macAddress.replace(/[:-]/g, '').toUpperCase();
    if (macClean.length !== 12) {
        return callback(new Error('Invalid MAC address: ' + macAddress));
    }

    const timestamp = new Date().toISOString();
    logs.push({ time: timestamp, type: 'info', msg: 'WOL: Sending to ' + macAddress + ' @ ' + broadcastIP });

    console.log('[WOL] Sending magic packet to MAC=' + macAddress + ' IP=' + broadcastIP + ' port=' + port);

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
        console.log('[WOL] Socket bound, sending to', broadcastIP + ':' + port);
        client.send(buffer, 0, buffer.length, port, broadcastIP, (err) => {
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
    const broadcastIP = pc.ip || '255.255.255.255';
    console.log('[API] Wake request for:', pc.name, pc.mac, broadcastIP);

    sendMagicPacket(pc.mac, broadcastIP, 9, (error) => {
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

app.listen(PORT, () => {
    console.log(`Wake-on-LAN app running at http://localhost:${PORT}`);
});