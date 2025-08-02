class SonautoDJStation {
    constructor() {
        this.ws = null;
        this.audioContext = null;
        this.decks = {
            A: { audio: null, source: null, playing: false, cuePoint: 0 },
            B: { audio: null, source: null, playing: false, cuePoint: 0 }
        };
        this.masterGain = null;
        this.crossfaderValue = 50;
        this.generationTasks = new Map();
        
        this.init();
    }

    async init() {
        await this.initAudioContext();
        this.setupWebSocket();
        this.setupEventListeners();
        this.loadCredits();
        this.addStatusMessage('DJ Station initialized successfully', 'success');
    }

    async initAudioContext() {
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            this.masterGain = this.audioContext.createGain();
            this.masterGain.connect(this.audioContext.destination);
            
            // Initialize deck audio elements
            this.decks.A.audio = new Audio();
            this.decks.B.audio = new Audio();
            
            // Setup audio routing
            this.setupAudioRouting('A');
            this.setupAudioRouting('B');
            
        } catch (error) {
            console.error('Failed to initialize audio context:', error);
            this.addStatusMessage('Audio initialization failed', 'error');
        }
    }

    setupAudioRouting(deckId) {
        const deck = this.decks[deckId];
        
        if (deck.audio) {
            // Create audio nodes
            deck.source = this.audioContext.createMediaElementSource(deck.audio);
            deck.gainNode = this.audioContext.createGain();
            deck.filterHigh = this.audioContext.createBiquadFilter();
            deck.filterMid = this.audioContext.createBiquadFilter();
            deck.filterLow = this.audioContext.createBiquadFilter();
            
            // Configure filters
            deck.filterHigh.type = 'highshelf';
            deck.filterHigh.frequency.value = 3000;
            deck.filterMid.type = 'peaking';
            deck.filterMid.frequency.value = 1000;
            deck.filterMid.Q.value = 1;
            deck.filterLow.type = 'lowshelf';
            deck.filterLow.frequency.value = 300;
            
            // Connect audio graph
            deck.source
                .connect(deck.filterHigh)
                .connect(deck.filterMid)
                .connect(deck.filterLow)
                .connect(deck.gainNode)
                .connect(this.masterGain);
        }
    }

    setupWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}`;
        
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            this.addStatusMessage('Connected to server', 'success');
        };
        
        this.ws.onmessage = (event) => {
            const data = JSON.parse(event.data);
            this.handleWebSocketMessage(data);
        };
        
        this.ws.onclose = () => {
            this.addStatusMessage('Disconnected from server', 'warning');
            // Attempt reconnection
            setTimeout(() => this.setupWebSocket(), 5000);
        };
        
        this.ws.onerror = (error) => {
            console.error('WebSocket error:', error);
            this.addStatusMessage('Connection error', 'error');
        };
    }

    setupEventListeners() {
        // Download server button
        document.getElementById('downloadServerBtn').addEventListener('click', () => {
            this.downloadServer();
        });

        // Deck controls
        ['A', 'B'].forEach(deckId => {
            // Play/Pause buttons
            document.getElementById(`play${deckId}`).addEventListener('click', () => {
                this.togglePlayback(deckId);
            });
            
            // Cue buttons
            document.getElementById(`cue${deckId}`).addEventListener('click', () => {
                this.setCuePoint(deckId);
            });
            
            // Tempo controls
            const tempoSlider = document.getElementById(`tempo${deckId}`);
            tempoSlider.addEventListener('input', (e) => {
                this.setTempo(deckId, parseFloat(e.target.value));
            });
            
            // Volume controls
            document.getElementById(`volume${deckId}`).addEventListener('input', (e) => {
                this.setVolume(deckId, parseFloat(e.target.value));
            });
            
            // EQ controls
            ['high', 'mid', 'low'].forEach(freq => {
                document.getElementById(`${freq}${deckId}`).addEventListener('input', (e) => {
                    this.setEQ(deckId, freq, parseFloat(e.target.value));
                });
            });
            
            // Load and generate buttons
            document.getElementById(`loadDeck${deckId}`).addEventListener('click', () => {
                this.loadTrackToDeck(deckId);
            });
            
            document.getElementById(`generateDeck${deckId}`).addEventListener('click', () => {
                this.showGenerationModal(deckId);
            });
        });
        
        // Crossfader
        document.getElementById('crossfader').addEventListener('input', (e) => {
            this.setCrossfader(parseInt(e.target.value));
        });
        
        // Master volume
        document.getElementById('masterVolume').addEventListener('input', (e) => {
            this.setMasterVolume(parseFloat(e.target.value));
        });
        
        // Generation panel
        document.getElementById('toggleGenerationPanel').addEventListener('click', () => {
            this.toggleGenerationPanel();
        });
        
        // Generation form
        document.getElementById('generateBtn').addEventListener('click', () => {
            this.generateTrack();
        });
        
        document.getElementById('extendBtn').addEventListener('click', () => {
            this.extendTrack();
        });
        
        document.getElementById('inpaintBtn').addEventListener('click', () => {
            this.inpaintTrack();
        });
        
        // Modal controls
        document.querySelector('.close-modal').addEventListener('click', () => {
            this.closeGenerationModal();
        });
        
        // Form value displays
        document.getElementById('promptStrength').addEventListener('input', (e) => {
            document.getElementById('promptStrengthValue').textContent = e.target.value;
        });
        
        document.getElementById('balanceStrength').addEventListener('input', (e) => {
            document.getElementById('balanceStrengthValue').textContent = e.target.value;
        });
        
        // Waveform click handling
        ['A', 'B'].forEach(deckId => {
            const canvas = document.getElementById(`waveform${deckId}`);
            canvas.addEventListener('click', (e) => {
                this.seekToPosition(deckId, e);
            });
        });
    }

    handleWebSocketMessage(data) {
        switch (data.type) {
            case 'generation_status':
                this.updateGenerationStatus(data);
                break;
            case 'generation_complete':
                this.handleGenerationComplete(data);
                break;
            case 'generation_error':
                this.handleGenerationError(data);
                break;
            case 'credits_update':
                this.updateCredits(data.credits);
                break;
            default:
                console.log('Unknown message type:', data.type);
        }
    }

    // Audio Control Methods
    togglePlayback(deckId) {
        const deck = this.decks[deckId];
        const button = document.getElementById(`play${deckId}`);
        
        if (deck.playing) {
            deck.audio.pause();
            deck.playing = false;
            button.innerHTML = '<i class="fas fa-play"></i>';
            this.addStatusMessage(`Deck ${deckId} paused`, 'warning');
        } else {
            // Resume audio context if suspended
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume();
            }
            
            deck.audio.play();
            deck.playing = true;
            button.innerHTML = '<i class="fas fa-pause"></i>';
            this.addStatusMessage(`Deck ${deckId} playing`, 'success');
        }
        
        this.updateWaveform(deckId);
    }

    setCuePoint(deckId) {
        const deck = this.decks[deckId];
        if (deck.audio) {
            deck.cuePoint = deck.audio.currentTime;
            this.addStatusMessage(`Cue point set for Deck ${deckId}`, 'success');
        }
    }

    setTempo(deckId, value) {
        const deck = this.decks[deckId];
        if (deck.audio) {
            deck.audio.playbackRate = value;
            document.getElementById(`tempoValue${deckId}`).textContent = Math.round(value * 100) + '%';
        }
    }

    setVolume(deckId, value) {
        const deck = this.decks[deckId];
        if (deck.gainNode) {
            // Apply crossfader effect
            let finalVolume = value;
            if (deckId === 'A') {
                finalVolume *= (100 - this.crossfaderValue) / 100;
            } else {
                finalVolume *= this.crossfaderValue / 100;
            }
            deck.gainNode.gain.value = finalVolume;
        }
    }

    setEQ(deckId, frequency, value) {
        const deck = this.decks[deckId];
        if (deck[`filter${frequency.charAt(0).toUpperCase() + frequency.slice(1)}`]) {
            const filter = deck[`filter${frequency.charAt(0).toUpperCase() + frequency.slice(1)}`];
            filter.gain.value = (value - 1) * 12; // Convert to dB
        }
    }

    setCrossfader(value) {
        this.crossfaderValue = value;
        // Update both deck volumes
        this.setVolume('A', document.getElementById('volumeA').value);
        this.setVolume('B', document.getElementById('volumeB').value);
    }

    setMasterVolume(value) {
        if (this.masterGain) {
            this.masterGain.gain.value = value;
        }
    }

    // Track Loading
    loadTrackToDeck(deckId) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'audio/*';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                const url = URL.createObjectURL(file);
                this.loadAudioToDeck(deckId, url, file.name);
            }
        };
        input.click();
    }

    loadAudioToDeck(deckId, url, title) {
        const deck = this.decks[deckId];
        
        deck.audio.src = url;
        deck.audio.load();
        
        deck.audio.onloadedmetadata = () => {
            document.getElementById(`trackTitle${deckId}`).textContent = title;
            document.getElementById(`duration${deckId}`).textContent = this.formatTime(deck.audio.duration);
            this.generateWaveform(deckId);
            this.addStatusMessage(`Track loaded to Deck ${deckId}: ${title}`, 'success');
        };
        
        deck.audio.ontimeupdate = () => {
            this.updateTimeDisplay(deckId);
            this.updatePlayhead(deckId);
        };
    }

    // Waveform Generation
    generateWaveform(deckId) {
        const canvas = document.getElementById(`waveform${deckId}`);
        const ctx = canvas.getContext('2d');
        const width = canvas.width = canvas.offsetWidth;
        const height = canvas.height = canvas.offsetHeight;
        
        // Clear canvas
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, 0, width, height);
        
        // Generate fake waveform (in real implementation, would analyze audio)
        ctx.fillStyle = '#ff6b00';
        const bars = 200;
        const barWidth = width / bars;
        
        for (let i = 0; i < bars; i++) {
            const barHeight = Math.random() * height * 0.8;
            const x = i * barWidth;
            const y = (height - barHeight) / 2;
            
            ctx.fillRect(x, y, barWidth - 1, barHeight);
        }
    }

    updateWaveform(deckId) {
        // Update waveform animation when playing
        if (this.decks[deckId].playing) {
            requestAnimationFrame(() => this.updateWaveform(deckId));
        }
    }

    updateTimeDisplay(deckId) {
        const deck = this.decks[deckId];
        if (deck.audio) {
            document.getElementById(`currentTime${deckId}`).textContent = this.formatTime(deck.audio.currentTime);
        }
    }

    updatePlayhead(deckId) {
        const deck = this.decks[deckId];
        const playhead = document.getElementById(`playhead${deckId}`);
        
        if (deck.audio && deck.audio.duration) {
            const progress = deck.audio.currentTime / deck.audio.duration;
            playhead.style.left = (progress * 100) + '%';
        }
    }

    seekToPosition(deckId, event) {
        const deck = this.decks[deckId];
        const canvas = event.target;
        const rect = canvas.getBoundingClientRect();
        const clickX = event.clientX - rect.left;
        const progress = clickX / rect.width;
        
        if (deck.audio && deck.audio.duration) {
            deck.audio.currentTime = progress * deck.audio.duration;
        }
    }

    // Generation Methods
    showGenerationModal(targetDeck = null) {
        this.targetDeck = targetDeck;
        const modal = document.getElementById('generationModal');
        modal.style.display = 'block';
        
        // Reset modal content
        document.getElementById('taskId').textContent = '-';
        document.getElementById('currentStatus').textContent = '-';
        document.getElementById('timeElapsed').textContent = '0s';
        document.getElementById('progressFill').style.width = '0%';
        document.getElementById('generationStatus').textContent = 'Ready to generate...';
    }

    closeGenerationModal() {
        document.getElementById('generationModal').style.display = 'none';
    }

    async generateTrack() {
        const prompt = document.getElementById('promptInput').value;
        const tags = document.getElementById('tagsInput').value.split(',').map(t => t.trim()).filter(t => t);
        const lyrics = document.getElementById('lyricsInput').value;
        const instrumental = document.getElementById('instrumentalToggle').checked;
        const promptStrength = parseFloat(document.getElementById('promptStrength').value);
        const balanceStrength = parseFloat(document.getElementById('balanceStrength').value);
        
        if (!prompt && !tags.length && !lyrics) {
            this.addStatusMessage('Please provide at least a prompt, tags, or lyrics', 'error');
            return;
        }
        
        const payload = {
            action: 'generate',
            prompt: prompt || undefined,
            tags: tags.length ? tags : undefined,
            lyrics: !instrumental ? lyrics || undefined : undefined,
            instrumental,
            prompt_strength: promptStrength,
            balance_strength: balanceStrength,
            output_format: 'mp3'
        };
        
        this.ws.send(JSON.stringify(payload));
        this.addStatusMessage('Generation request sent...', 'success');
    }

    async extendTrack() {
        // Implementation for extending tracks
        this.addStatusMessage('Extend functionality coming soon...', 'warning');
    }

    async inpaintTrack() {
        // Implementation for inpainting tracks
        this.addStatusMessage('Inpaint functionality coming soon...', 'warning');
    }

    updateGenerationStatus(data) {
        const modal = document.getElementById('generationModal');
        if (modal.style.display === 'block') {
            document.getElementById('taskId').textContent = data.task_id || '-';
            document.getElementById('currentStatus').textContent = data.status || '-';
            
            // Update progress based on status
            const progressMap = {
                'RECEIVED': 10,
                'PROMPT': 20,
                'TASK_SENT': 30,
                'GENERATE_TASK_STARTED': 40,
                'BEGINNING_GENERATION': 50,
                'GENERATING': 75,
                'DECOMPRESSING': 85,
                'SAVING': 95,
                'SUCCESS': 100
            };
            
            const progress = progressMap[data.status] || 0;
            document.getElementById('progressFill').style.width = progress + '%';
            document.getElementById('generationStatus').textContent = this.getStatusMessage(data.status);
            
            // Update elapsed time
            if (data.elapsed_seconds) {
                document.getElementById('timeElapsed').textContent = data.elapsed_seconds + 's';
            }
        }
        
        this.addStatusMessage(`Generation ${data.status.toLowerCase()}`, 'success');
    }

    handleGenerationComplete(data) {
        this.addStatusMessage('Track generated successfully!', 'success');
        
        if (data.song_paths && data.song_paths.length > 0) {
            const audioUrl = data.song_paths[0];
            const title = `Generated Track ${Date.now()}`;
            
            // Add to queue
            this.addToQueue(title, audioUrl);
            
            // Load to target deck if specified
            if (this.targetDeck) {
                this.loadAudioToDeck(this.targetDeck, audioUrl, title);
            }
        }
        
        // Close modal after delay
        setTimeout(() => {
            this.closeGenerationModal();
        }, 2000);
    }

    handleGenerationError(data) {
        this.addStatusMessage(`Generation failed: ${data.error}`, 'error');
        
        // Update modal
        document.getElementById('generationStatus').textContent = 'Generation failed';
        document.getElementById('currentStatus').textContent = 'FAILED';
    }

    getStatusMessage(status) {
        const messages = {
            'RECEIVED': 'Request received and validated',
            'PROMPT': 'Converting prompt to tags and lyrics',
            'TASK_SENT': 'Task sent to GPU cluster',
            'GENERATE_TASK_STARTED': 'GPU worker assigned and started',
            'BEGINNING_GENERATION': 'Starting music generation',
            'GENERATING': 'Creating your masterpiece...',
            'DECOMPRESSING': 'Finalizing audio quality',
            'SAVING': 'Uploading to server',
            'SUCCESS': 'Generation complete!',
            'FAILURE': 'Generation failed'
        };
        
        return messages[status] || status;
    }

    // Queue Management
    addToQueue(title, url) {
        const queueList = document.getElementById('queueList');
        const queueItem = document.createElement('div');
        queueItem.className = 'queue-item';
        queueItem.innerHTML = `
            <div class="queue-info">
                <div class="queue-title">${title}</div>
                <div class="queue-duration">1:35</div>
            </div>
            <div class="queue-actions">
                <button onclick="djStation.loadAudioToDeck('A', '${url}', '${title}')">→ A</button>
                <button onclick="djStation.loadAudioToDeck('B', '${url}', '${title}')">→ B</button>
            </div>
        `;
        queueList.appendChild(queueItem);
    }

    // UI Methods
    toggleGenerationPanel() {
        const panel = document.querySelector('.generation-panel .panel-content');
        const button = document.getElementById('toggleGenerationPanel');
        
        if (panel.style.display === 'none') {
            panel.style.display = 'block';
            button.innerHTML = '<i class="fas fa-chevron-up"></i>';
        } else {
            panel.style.display = 'none';
            button.innerHTML = '<i class="fas fa-chevron-down"></i>';
        }
    }

    addStatusMessage(message, type = 'info') {
        const statusMessages = document.getElementById('statusMessages');
        const messageEl = document.createElement('div');
        messageEl.className = `status-message ${type}`;
        messageEl.textContent = `${new Date().toLocaleTimeString()}: ${message}`;
        
        statusMessages.insertBefore(messageEl, statusMessages.firstChild);
        
        // Keep only last 10 messages
        while (statusMessages.children.length > 10) {
            statusMessages.removeChild(statusMessages.lastChild);
        }
    }

    async loadCredits() {
        try {
            const response = await fetch('/api/credits');
            const data = await response.json();
            this.updateCredits(data.num_credits + data.num_credits_payg);
        } catch (error) {
            console.error('Failed to load credits:', error);
            document.getElementById('creditsCount').textContent = 'Error';
        }
    }

    updateCredits(credits) {
        document.getElementById('creditsCount').textContent = credits;
    }

    formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = Math.floor(seconds % 60);
        return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    }

    downloadServer() {
        // Create a link to download the server files
        const link = document.createElement('a');
        link.href = '/api/download-server';
        link.download = 'sonauto-dj-server.zip';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        this.addStatusMessage('Server download initiated', 'success');
    }
}

// Initialize DJ Station when page loads
let djStation;
document.addEventListener('DOMContentLoaded', () => {
    djStation = new SonautoDJStation();
});

// Make djStation globally available for inline handlers
window.djStation = djStation;