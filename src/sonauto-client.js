const axios = require('axios');

class SonautoClient {
    constructor(apiKey) {
        this.apiKey = apiKey;
        this.baseUrl = 'https://api.sonauto.ai/v1';
        this.client = axios.create({
            baseURL: this.baseUrl,
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            timeout: 30000
        });
    }

    async generateTrack(params) {
        try {
            const response = await this.client.post('/generations', {
                tags: params.tags,
                lyrics: params.lyrics,
                prompt: params.prompt,
                instrumental: params.instrumental || false,
                prompt_strength: params.prompt_strength || 2.3,
                balance_strength: params.balance_strength || 0.7,
                seed: params.seed,
                webhook_url: params.webhook_url,
                num_songs: params.num_songs || 1,
                output_format: params.output_format || 'ogg',
                output_bit_rate: params.output_bit_rate
            });
            
            return response.data;
        } catch (error) {
            console.error('Generate track error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }

    async extendTrack(params) {
        try {
            const response = await this.client.post('/generations/extend', {
                tags: params.tags,
                lyrics: params.lyrics,
                prompt: params.prompt,
                instrumental: params.instrumental || false,
                prompt_strength: params.prompt_strength || 2.3,
                balance_strength: params.balance_strength || 0.7,
                seed: params.seed,
                webhook_url: params.webhook_url,
                num_songs: params.num_songs || 1,
                output_format: params.output_format || 'ogg',
                output_bit_rate: params.output_bit_rate,
                audio_url: params.audio_url,
                audio_base64: params.audio_base64,
                side: params.side || 'right',
                extend_duration: params.extend_duration || 45.0,
                crop_duration: params.crop_duration || 0.0
            });
            
            return response.data;
        } catch (error) {
            console.error('Extend track error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }

    async inpaintTrack(params) {
        try {
            const response = await this.client.post('/generations/inpaint', {
                tags: params.tags,
                lyrics: params.lyrics,
                prompt: params.prompt,
                instrumental: params.instrumental || false,
                prompt_strength: params.prompt_strength || 2.3,
                balance_strength: params.balance_strength || 0.7,
                seed: params.seed,
                webhook_url: params.webhook_url,
                num_songs: params.num_songs || 1,
                output_format: params.output_format || 'ogg',
                output_bit_rate: params.output_bit_rate,
                audio_url: params.audio_url,
                audio_base64: params.audio_base64,
                sections: params.sections,
                selection_crop: params.selection_crop || false
            });
            
            return response.data;
        } catch (error) {
            console.error('Inpaint track error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }

    async getGeneration(taskId) {
        try {
            const response = await this.client.get(`/generations/${taskId}`);
            return response.data;
        } catch (error) {
            console.error('Get generation error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }

    async getGenerationStatus(taskId) {
        try {
            const response = await this.client.get(`/generations/status/${taskId}`);
            return response.data;
        } catch (error) {
            console.error('Get status error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }

    async getCredits() {
        try {
            const response = await this.client.get('/credits/balance');
            return response.data;
        } catch (error) {
            console.error('Get credits error:', error.response?.data || error.message);
            throw new Error(error.response?.data?.message || error.message);
        }
    }
}

module.exports = SonautoClient;

