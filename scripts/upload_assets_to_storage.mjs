import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!supabaseUrl || !serviceKey) {
  console.error('Missing required SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey);

async function uploadFolder(folderPath, bucketName) {
  if (!fs.existsSync(folderPath)) return;
  const files = fs.readdirSync(folderPath);

  for (const file of files) {
    const fullPath = path.join(folderPath, file);
    const stat = fs.statSync(fullPath);
    if (stat.isFile() && !file.startsWith('.')) {
      const ext = path.extname(file).toLowerCase();
      let contentType = 'image/jpeg';
      if (ext === '.png') contentType = 'image/png';
      else if (ext === '.webp') contentType = 'image/webp';
      else if (ext === '.svg') contentType = 'image/svg+xml';

      const fileBuffer = fs.readFileSync(fullPath);
      console.log(`Uploading ${file} to ${bucketName}...`);
      const { error } = await supabase.storage
        .from(bucketName)
        .upload(file, fileBuffer, {
          contentType,
          upsert: true
        });

      if (error) {
        console.error(`Failed to upload ${file}:`, error.message);
      }
    }
  }
}

async function uploadAll() {
  console.log('Uploading product images...');
  await uploadFolder('public/assets/products', 'product-images');
  console.log('Uploading category images...');
  await uploadFolder('public/assets/categories', 'category-images');
  console.log('Uploading banner images...');
  await uploadFolder('public/assets/banners', 'homepage-banners');
  console.log('Finished uploading assets to Supabase Storage.');
}

uploadAll();

