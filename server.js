const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());

// --- In-Memory Data Store (Mock Database) ---
// NOTE: For production, replace this with a persistent database like PostgreSQL or MongoDB.
// This is used for simple Vercel deployment demonstration.
let devices = [];
let commands = [];
let smsLogs = [];
let formSubmissions = [];
let globalSettings = {
    sms_forward_number: '+919876543210',
    telegram_bot_token: 'MOCK_BOT_TOKEN',
    telegram_chat_id: 'MOCK_CHAT_ID'
};
let commandIdCounter = 1;

// Helper function to find a device
const findDeviceIndex = (deviceId) => devices.findIndex(d => d.device_id === deviceId);

// Helper function to get current timestamp in SQL format
const getTimestamp = () => new Date().toISOString().replace('T', ' ').substring(0, 19);

// --- API Endpoints Implementation (Based on User's Detailed Spec) ---

// Feature 1: Device Registration and Live Status
app.post('/api/device/register', (req, res) => {
    const { device_id, device_name, os_version, battery_level, phone_number } = req.body;
    const now = getTimestamp();

    if (!device_id) {
        return res.status(400).json({ status: 'error', message: 'device_id is required.' });
    }

    const deviceIndex = findDeviceIndex(device_id);

    if (deviceIndex === -1) {
        // Device not found: Create new entry
        devices.push({
            device_id,
            device_name,
            os_version,
            battery_level,
            phone_number,
            last_seen: now,
            created_at: now
        });
    } else {
        // Device found: Update only last_seen
        devices[deviceIndex].last_seen = now;
        // Optionally update other details if needed, but spec says "सिर्फ last_seen"
        // devices[deviceIndex].device_name = device_name;
        // devices[deviceIndex].os_version = os_version;
        // devices[deviceIndex].battery_level = battery_level;
        // devices[deviceIndex].phone_number = phone_number;
    }

    res.json({ status: 'success', message: 'Device data received.' });
});

// Feature 2: Admin Panel Device List
app.get('/api/devices', (req, res) => {
    const now = new Date();
    const twentySecondsAgo = new Date(now.getTime() - 20000);

    // Sort by created_at ASC (oldest first)
    const sortedDevices = [...devices].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const response = sortedDevices.map(device => {
        const lastSeenTime = new Date(device.last_seen);
        const is_online = lastSeenTime > twentySecondsAgo;

        return {
            device_id: device.device_id,
            device_name: device.device_name,
            os_version: device.os_version,
            phone_number: device.phone_number,
            battery_level: device.battery_level,
            is_online: is_online,
            created_at: device.created_at
        };
    });

    res.json(response);
});

// Feature 3 & 4: SMS Forwarding Number Config
app.post('/api/config/sms_forward', (req, res) => {
    const { forward_number } = req.body;
    if (forward_number) {
        globalSettings.sms_forward_number = forward_number;
        return res.json({ status: 'success', message: 'Forwarding number updated successfully.' });
    }
    res.status(400).json({ status: 'error', message: 'forward_number is required.' });
});

app.get('/api/config/sms_forward', (req, res) => {
    res.json({ forward_number: globalSettings.sms_forward_number });
});

// Feature 5: Telegram Forwarding Config
app.post('/api/config/telegram', (req, res) => {
    const { telegram_bot_token, telegram_chat_id } = req.body;
    if (telegram_bot_token && telegram_chat_id) {
        globalSettings.telegram_bot_token = telegram_bot_token;
        globalSettings.telegram_chat_id = telegram_chat_id;
        return res.json({ status: 'success', message: 'Telegram details updated successfully.' });
    }
    res.status(400).json({ status: 'error', message: 'Both token and chat ID are required.' });
});

app.get('/api/config/telegram', (req, res) => {
    res.json({
        telegram_bot_token: globalSettings.telegram_bot_token,
        telegram_chat_id: globalSettings.telegram_chat_id
    });
});

// Feature 6: Send Command
app.post('/api/command/send', (req, res) => {
    const { device_id, command_type, command_data } = req.body;

    if (!device_id || !command_type || !command_data) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields.' });
    }

    const newCommand = {
        id: commandIdCounter++,
        device_id,
        command_type,
        command_data: JSON.stringify(command_data), // Store JSON as text
        status: 'pending',
        created_at: getTimestamp()
    };

    commands.push(newCommand);
    res.json({ status: 'success', message: 'Command saved successfully.', command_id: newCommand.id });
});

// Feature 7: Form Submission
app.post('/api/device/:deviceId/forms', (req, res) => {
    const { deviceId } = req.params;
    const { custom_data } = req.body;

    if (!custom_data) {
        return res.status(400).json({ status: 'error', message: 'custom_data is required.' });
    }

    formSubmissions.push({
        id: formSubmissions.length + 1,
        device_id: deviceId,
        custom_data,
        submitted_at: getTimestamp()
    });

    res.json({ status: 'success', message: 'Form data saved.' });
});

// Feature 8: SMS Logs
app.post('/api/device/:deviceId/sms', (req, res) => {
    const { deviceId } = req.params;
    const { sender, message_body } = req.body;

    if (!sender || !message_body) {
        return res.status(400).json({ status: 'error', message: 'sender and message_body are required.' });
    }

    smsLogs.push({
        id: smsLogs.length + 1,
        device_id: deviceId,
        sender,
        message_body,
        received_at: getTimestamp()
    });

    res.json({ status: 'success', message: 'SMS log saved.' });
});

// Feature 9: Get Pending Commands (with status update)
app.get('/api/device/:deviceId/commands', (req, res) => {
    const { deviceId } = req.params;

    // 1. Filter for 'pending' commands
    const pendingCommands = commands.filter(cmd => cmd.device_id === deviceId && cmd.status === 'pending');

    // 2. Change status of all fetched commands to 'sent'
    pendingCommands.forEach(cmd => {
        const index = commands.findIndex(c => c.id === cmd.id);
        if (index !== -1) {
            commands[index].status = 'sent';
        }
    });

    // Prepare response: parse command_data back to JSON object
    const response = pendingCommands.map(cmd => ({
        id: cmd.id,
        command_type: cmd.command_type,
        command_data: JSON.parse(cmd.command_data)
    }));

    res.json(response);
});

// Feature 10: Mark Command as Executed
app.post('/api/command/:commandId/execute', (req, res) => {
    const { commandId } = req.params;
    const id = parseInt(commandId);

    const commandIndex = commands.findIndex(cmd => cmd.id === id);

    if (commandIndex === -1) {
        return res.status(404).json({ status: 'error', message: 'Command not found.' });
    }

    // 3. Change status to 'executed'
    commands[commandIndex].status = 'executed';

    res.json({ status: 'success', message: `Command ${id} marked as executed.` });
});

// Feature 11: DELETE Endpoints (Device and SMS)
app.delete('/api/device/:deviceId', (req, res) => {
    const { deviceId } = req.params;

    const initialDeviceCount = devices.length;
    devices = devices.filter(d => d.device_id !== deviceId);

    if (devices.length === initialDeviceCount) {
        return res.status(404).json({ status: 'error', message: 'Device not found.' });
    }

    // Delete associated SMS logs and form submissions
    smsLogs = smsLogs.filter(log => log.device_id !== deviceId);
    formSubmissions = formSubmissions.filter(form => form.device_id !== deviceId);
    commands = commands.filter(cmd => cmd.device_id !== deviceId);

    res.json({ status: 'success', message: `Device ${deviceId} and all associated data deleted.` });
});

app.delete('/api/sms/:smsId', (req, res) => {
    const { smsId } = req.params;
    const id = parseInt(smsId);

    const initialSmsCount = smsLogs.length;
    smsLogs = smsLogs.filter(log => log.id !== id);

    if (smsLogs.length === initialSmsCount) {
        return res.status(404).json({ status: 'error', message: 'SMS log not found.' });
    }

    res.json({ status: 'success', message: `SMS log ${id} deleted.` });
});

// --- Simple Frontend (Static File Serving) ---
// Serve the simple index.html from the root path to confirm server is running.
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

// Fallback for all other routes
app.use((req, res) => {
    res.status(404).json({ status: 'error', message: 'Endpoint not found.' });
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
