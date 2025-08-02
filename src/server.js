const express = require('express');
const WebSocket = require('ws');
const http = require('http');
const path = require('path');
const cors = require('cors');
const fs = require('fs-extra');
const SonautoClient = require('./sonauto-client');
const AudioManager = require('./audio-manager');

class SonautoDJServer {
    constructor() {
        this.app = express();
        this.server = http.createServer(this.app);
        this.wss = new WebSocket.Server({ server: this.server });
        this.sonauto = new SonautoClient(process.env.SONAUTO_API_KEY);
        this.audioManager = new AudioManager();
        this.clients = new Map();
        this.activeTasks = new Map();
        
        this.setupMiddleware();
        this.setupRoutes();
        this.setupWebSocket();
    }

    setupMiddleware() {
        this.app.use(cors());
        this.app.use(express.json({ limit: '50mb' }));
        this.app.use(express.static(path.join(__dirname, '..')));
        
        // Create necessary directories
        fs.ensureDirSync(path.join(__dirname, '../generated'));
        fs.ensureDirSync(path.join(__dirname, '../uploads'));
    }

    setupRoutes() {
        // Serve main page
        this.app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, '../index.html'));
        });

        // Download server endpoint
        this.app.get('/api/download-server', (req, res) => {
            // This would create a zip of the server files
            res.json({ message: 'Server download functionality - implementation depends on requirements' });
        });

        // API Routes
        this.app.get('/api/credits', async (req, res) => {
            try {
                const credits = await this.sonauto.getCredits();
                res.json(credits);
            } catch (error) {
                console.error('Credits fetch error:', error);
                res.status(500).json({ error: 'Failed to fetch credits' });
            }
        });

        this.app.get('/api/generation/:taskId', async (req, res) => {
            try {
                const result = await this.sonauto.getGeneration(req.params.taskId);
                res.json(result);
            } catch (error) {
                console.error('Generation fetch error:', error);
                res.status(500).json({ error: 'Failed to fetch generation' });
            }
        });

        this.app.get('/api/generation/status/:taskId', async (req, res) => {
            try {
                const status = await this.sonauto.getGenerationStatus(req.params.taskId);
                res.send(status);
            } catch (error) {
                console.error('Status fetch error:', error);
                res.status(500).json({ error: 'Failed to fetch status' });
            }
        });

        // Audio serving
        this.app.get('/audio/:filename', (req, res) => {
            const filename = req.params.filename;
            const filePath = path.join(__dirname, '../generated', filename);
            
            if (fs.existsSync(filePath)) {
                res.sendFile(filePath);
            } else {
                res.status(404).json({ error: 'Audio file not found' });
            }
        });

        // Health check
        this.app.get('/health', (req, res) => {
            res.json({ 
                status: 'healthy', 
                timestamp: new Date().toISOString(),
                activeConnections: this.clients.size,
                activeTasks: this.activeTasks.size
            });
        });
    }

    setupWebSocket() {
        this.wss.on('connection', (ws, req) => {
            const clientId = this.generateClientId();
            this.clients.set(clientId, ws);
            
            console.log(`Client ${clientId} connected`);
            
            ws.on('message', async (message) => {
                try {
                    const data = JSON.parse(message);
                    await this.handleWebSocketMessage(clientId, data);
                } catch (error) {
                    console.error('WebSocket message error:', error);
                    this.sendToClient(clientId, {
                        type: 'error',
                        message: 'Invalid message format'
                    });
                }
            });
            
            ws.on('close', () => {
                console.log(`Client ${clientId} disconnected`);
                this.clients.delete(clientId);
            });
            
            ws.on('error', (error) => {
                console.error(`WebSocket error for client ${clientId}:`, error);
                this.clients.delete(clientId);
            });
            
            // Send initial credits
            this.sendCreditsUpdate(clientId);
        });
    }

    async handleWebSocketMessage(clientId, data) {
        switch (data.action) {
            case 'generate':
                await this.handleGeneration(clientId, data);
                break;
            case 'extend':
                await this.handleExtension(clientId, data);
                break;
            case 'inpaint':
                await this.handleInpainting(clientId, data);
                break;
            case 'get_status':
                await this.handleStatusRequest(clientId, data);
                break;
            default:
                this.sendToClient(clientId, {
                    type: 'error',
                    message: `Unknown action: ${data.action}`
                });
        }
    }

    async handleGeneration(clientId, data) {
        try {
            console.log('Starting generation for client:', clientId);
            
            // Start generation
            const taskResponse = await this.sonauto.generateTrack({
                prompt: data.prompt,
                tags: data.tags,
                lyrics: data.lyrics,
                instrumental: data.instrumental,
                prompt_strength: data.prompt_strength,
                balance_strength: data.balance_strength,
                output_format: data.output_format || 'mp3'
            });
            
            const taskId = taskResponse.task_id;
            this.activeTasks.set(taskId, { clientId, startTime: Date.now() });
            
            console.log(`Generation started with task ID: ${taskId}`);
            
            // Start polling for status
            this.pollGenerationStatus(taskId);
            
            this.sendToClient(clientId, {
                type: 'generation_started',
                task_id: taskId
            });
            
        } catch (error) {
            console.error('Generation error:', error);
            this.sendToClient(clientId, {
                type: 'generation_error',
                error: error.message
            });
        }
    }

    async handleExtension(clientId, data) {
        try {
            const taskResponse = await this.sonauto.extendTrack({
                audio_url: data.audio_url,
                prompt: data.prompt,
                tags: data.tags,
                lyrics: data.lyrics,
                side: data.side || 'right',
                extend_duration: data.extend_duration || 45.0,
                output_format: data.output_format || 'mp3'
            });
            
            const taskId = taskResponse.task_id;
            this.activeTasks.set(taskId, { clientId, startTime: Date.now() });
            
            this.pollGenerationStatus(taskId);
            
            this.sendToClient(clientId, {
                type: 'extension_started',
                task_id: taskId
            });
            
        } catch (error) {
            console.error('Extension error:', error);
            this.sendToClient(clientId, {
                type: 'generation_error',
                error: error.message
            });
        }
    }

    async handleInpainting(clientId, data) {
        try {
            const taskResponse = await this.sonauto.inpaintTrack({
                audio_url: data.audio_url,
                sections: data.sections,
                lyrics: data.lyrics,
                prompt: data.prompt,
                tags: data.tags,
                output_format: data.output_format || 'mp3'
            });
            
            const taskId = taskResponse.task_id;
            this.activeTasks.set(taskId, { clientId, startTime: Date.now() });
            
            this.pollGenerationStatus(taskId);
            
            this.sendToClient(clientId, {
                type: 'inpainting_started',
                task_id: taskId
            });
            
        } catch (error) {
            console.error('Inpainting error:', error);
            this.sendToClient(clientId, {
                type: 'generation_error',
                error: error.message
            });
        }
    }

    async pollGenerationStatus(taskId) {
        const maxAttempts = 120; // 10 minutes max
        let attempts = 0;
        
        const poll = async () => {
            try {
                const task = this.activeTasks.get(taskId);
                if (!task) return; // Task was cancelled
                
                const status = await this.sonauto.getGenerationStatus(taskId);
                const elapsedSeconds = Math.floor((Date.now() - task.startTime) / 1000);
                
                this.sendToClient(task.clientId, {
                    type: 'generation_status',
                    task_id: taskId,
                    status: status,
                    elapsed_seconds: elapsedSeconds
                });
                
                if (status === 'SUCCESS') {
                    // Get the full generation result
                    const result = await this.sonauto.getGeneration(taskId);
                    
                    // Download and serve audio files locally
                    const localPaths = await this.audioManager.downloadAudioFiles(
                        result.song_paths, 
                        taskId
                    );
                    
                    this.sendToClient(task.clientId, {
                        type: 'generation_complete',
                        task_id: taskId,
                        song_paths: localPaths,
                        result: result
                    });
                    
                    this.activeTasks.delete(taskId);
                    await this.sendCreditsUpdate(task.clientId);
                    
                } else if (status === 'FAILURE') {
                    const result = await this.sonauto.getGeneration(taskId);
                    
                    this.sendToClient(task.clientId, {
                        type: 'generation_error',
                        task_id: taskId,
                        error: result.error_message || 'Generation failed'
                    });
                    
                    this.activeTasks.delete(taskId);
                    
                } else if (attempts < maxAttempts) {
                    // Continue polling
                    setTimeout(poll, 5000); // Poll every 5 seconds
                    attempts++;
                } else {
                    // Timeout
                    this.sendToClient(task.clientId, {
                        type: 'generation_error',
                        task_id: taskId,
                        error: 'Generation timeout'
                    });
                    
                    this.activeTasks.delete(taskId);
                }
                
            } catch (error) {
                console.error('Polling error:', error);
                
                const task = this.activeTasks.get(taskId);
                if (task) {
                    this.sendToClient(task.clientId, {
                        type: 'generation_error',
                        task_id: taskId,
                        error: error.message
                    });
                    
                    this.activeTasks.delete(taskId);
                }
            }
        };
        
        // Start polling
        setTimeout(poll, 2000); // First poll after 2 seconds
    }

    async sendCreditsUpdate(clientId) {
        try {
            const credits = await this.sonauto.getCredits();
            this.sendToClient(clientId, {
                type: 'credits_update',
                credits: credits.num_credits + credits.num_credits_payg
            });
        } catch (error) {
            console.error('Failed to fetch credits:', error);
        }
    }

    sendToClient(clientId, data) {
        const client = this.clients.get(clientId);
        if (client && client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    }

    broadcast(data) {
        this.clients.forEach((client, clientId) => {
            this.sendToClient(clientId, data);
        });
    }

    generateClientId() {
        return Math.random().toString(36).substr(2, 9);
    }

    start(port = 3000) {
        this.server.listen(port, () => {
            console.log(`🎧 Sonauto DJ Station running on port ${port}`);
            console.log(`🌐 Open http://localhost:${port} to start DJing!`);
            
            if (!process.env.SONAUTO_API_KEY) {
                console.warn('⚠️  SONAUTO_API_KEY environment variable not set!');
                console.warn('   Set it with: export SONAUTO_API_KEY=your_api_key');
            }
        });
    }
}

// Start server if run directly
if (require.main === module) {
    const server = new SonautoDJServer();
    const port = process.env.PORT || 3000;
    server.start(port);
}

module.exports = SonautoDJServer;