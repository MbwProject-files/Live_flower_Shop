const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

/**
 * Compresses an image to be under a certain size limit if possible.
 * @param {string} inputPath 
 * @param {string} uploadDir 
 * @param {number} sizeLimitKB 
 * @returns {Promise<{filename: string, path: string, size: number}>}
 */
async function compressImage(inputPath, uploadDir, sizeLimitKB = 200) {
    const ext = path.extname(inputPath).toLowerCase();
    const filename = path.basename(inputPath, ext);
    // Clean filename and ensure lowercase
    const cleanBasename = filename.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();
    const outputFilename = `${cleanBasename}.webp`;
    const outputPath = path.join(uploadDir, outputFilename);

    let quality = 80;
    let width = null;

    const metadata = await sharp(inputPath).metadata();
    
    // Resize if too large (sanity check)
    if (metadata.width > 1600) {
        width = 1600;
    }

    let processed = false;
    let lastSize = 0;

    // Initial compression
    await sharp(inputPath)
        .resize(width)
        .webp({ quality })
        .toFile(outputPath);

    lastSize = fs.statSync(outputPath).size / 1024;

    // Iterative compression if still over limit
    while (lastSize > sizeLimitKB && quality > 20) {
        quality -= 10;
        if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        
        await sharp(inputPath)
            .resize(width)
            .webp({ quality })
            .toFile(outputPath);
        
        lastSize = fs.statSync(outputPath).size / 1024;
    }

    // If still over limit, maybe resize smaller?
    if (lastSize > sizeLimitKB) {
        quality = 60;
        width = 800;
        if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);

        await sharp(inputPath)
            .resize(width)
            .webp({ quality })
            .toFile(outputPath);
        
        lastSize = fs.statSync(outputPath).size / 1024;
    }

    // Clean up original if it was a temp upload
    // But usually multer saves it to a temp name first.
    
    return {
        filename: outputFilename,
        path: outputPath,
        size: lastSize
    };
}

module.exports = { compressImage };
