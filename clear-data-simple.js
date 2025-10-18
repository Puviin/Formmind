// Simple script to clear database using direct API calls
const https = require('https');
const http = require('http');

function makeRequest(url, method = 'POST', data = null) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname,
      method: method,
      headers: {
        'Content-Type': 'application/json',
      }
    };

    if (data) {
      const jsonData = JSON.stringify(data);
      options.headers['Content-Length'] = Buffer.byteLength(jsonData);
    }

    const client = urlObj.protocol === 'https:' ? https : http;
    const req = client.request(options, (res) => {
      let responseData = '';
      res.on('data', (chunk) => {
        responseData += chunk;
      });
      res.on('end', () => {
        try {
          const result = JSON.parse(responseData);
          resolve({ status: res.statusCode, data: result });
        } catch (e) {
          resolve({ status: res.statusCode, data: responseData });
        }
      });
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
}

async function clearDatabase() {
  try {
    console.log('🗑️ Attempting to clear database via API...');
    
    // Try the reset-data endpoint
    const response = await makeRequest('http://localhost:3000/api/admin/reset-data', 'POST');
    
    if (response.status === 200) {
      console.log('✅ Database cleared successfully!');
      console.log('Response:', response.data);
    } else {
      console.log('❌ Failed to clear database. Status:', response.status);
      console.log('Response:', response.data);
    }
    
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.log('Make sure the development server is running on localhost:3000');
  }
}

clearDatabase();
