const axios = require('axios');
const fs = require('fs-extra');
const path = require('path');

class AudioManager {
    constructor() {
        this.downloadDir = path.join(__dirname, '../generated');
        fs.ensureDirSync(this.downloadDir);
    }

    async downloadAudioFiles(songPaths, taskId) {
        const localPaths = [];
        
        for (let i = 0; i < songPaths.length; i++) {
            const url = songPaths[i];
            const filename = `${taskId}_${i}.mp3`;
            const localPath = path.join(this.downloadDir, filename);
            
            try {
                console.log(`Downloading audio file: ${url}`);
                
                const response = await axios({
                    method: 'GET',
                    url: url,
                    responseType: 'stream',
                    timeout: 60000 // 1 minute timeout
                });
                
                const writer = fs.createWriteStream(localPath);
                response.data.pipe(writer);
                
                await new Promise((resolve, reject) => {
                    writer.on('finish', resolve);
                    writer.on('error', reject);
                });
                
                // Return relative URL for serving
                localPaths.push(`/audio/${filename}`);
                console.log(`Audio file downloaded: ${filename}`);
                
            } catch (error) {
                console.error(`Failed to download ${url}:`, error.message);
                // Still add the original URL as fallback
                localPaths.push(url);
            }
        }
        
        return localPaths;
    }

    async cleanupOldFiles(maxAgeHours = 24) {
        try {
            const files = await fs.readdir(this.downloadDir);
            const now = Date.now();
            const maxAge = maxAgeHours * 60 * 60 * 1000;
            
            for (const file of files) {
                const filePath = path.join(this.downloadDir, file);
                const stats = await fs.stat(filePath);
                
                if (now - stats.mtime.getTime() > maxAge) {
                    await fs.unlink(filePath);
                    console.log(`Cleaned up old file: ${file}`);
                }
            }
        } catch (error) {
            console.error('Error cleaning up files:', error);
        }
    }

    getFileInfo(filename) {
        const filePath = path.join(this.downloadDir, filename);
        
        if (fs.existsSync(filePath)) {
            const stats = fs.statSync(filePath);
            return {
                exists: true,
                size: stats.size,
                created: stats.birthtime,
                modified: stats.mtime
            };
        }
        
        return { exists: false };
    }
}

module.exports = AudioManager;

