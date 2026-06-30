const express = require('express');
const dgram = require('dgram');
const path = require('path');

// Wake-on-LAN magic packet sender
function sendMagicPacket(macAddress, broadcastIP, port = 9, callback) {
    const mac = macAddress.replace(/[:-]/g, '').toUpperCase();
    if (mac.length !== 12) {
        return callback(new Error('Invalid MAC address'));
    }

    // Create magic packet: 6 bytes of 0xFF followed by MAC repeated 16 times
    const buffer = Buffer.alloc(102);
    for (let i = 0; i < 6; i++) {
        buffer[i] = 0xFF;
    }
    for (let i = 1; i <= 16; i++) {
        for (let j = 0; j < 6; j++) {
            buffer[i * 6 + j] = parseInt(mac.substr(j * 2, 2), 16);
        }
    }

    const client = dgram.createSocket('udp4');
    client.bind(() => {
        client.setBroadcast(true);
        client.send(buffer, 0, buffer.length, port, broadcastIP, (err) => {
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

    sendMagicPacket(pc.mac, broadcastIP, 9, (error) => {
        if (error) {
            console.error('Wake error:', error);
            return res.status(500).json({ error: error.message });
        }
        console.log(`Magic packet sent to ${pc.name} (${pc.mac})`);
        res.json({ success: true, message: `Wake signal sent to ${pc.name}` });
    });
});

// Serve frontend
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`Wake-on-LAN app running at http://localhost:${PORT}`);
});