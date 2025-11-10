// Import required modules
const express = require('express');
const mysql = require('mysql2/promise');
const { JsonRpcProvider, Wallet, Contract } = require('ethers');
const path = require('path');
require('dotenv').config();
const cors = require('cors'); // Import the cors middleware

// Create an Express application
const app = express();
const port = 3000;

// Middleware
app.use(express.json());
app.use(express.static('public')); // Serve static files from the 'public' directory
app.use(cors()); // Use cors middleware to allow cross-origin requests

// Database connection pool
const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Ethers.js setup
const providerUrl = process.env.PROVIDER_URL;
const privateKey = process.env.PRIVATE_KEY;
const contractAddress = process.env.CONTRACT_ADDRESS;
const contractAbi = JSON.parse(process.env.CONTRACT_ABI);

const provider = new JsonRpcProvider(providerUrl);
const signer = new Wallet(privateKey, provider);
const micropaymentContract = new Contract(contractAddress, contractAbi, signer);

// API endpoint to get articles
app.get('/articles', async (req, res) => {
    try {
        const [rows] = await pool.execute('SELECT id, title, summary, price_wei FROM articles');
        res.json(rows);
    } catch (error) {
        console.error('Failed to fetch articles:', error);
        res.status(500).json({ error: 'Failed to fetch articles. Make sure your server is running and database is connected.' });
    }
});

// Listen for the ArticlePaid event from the smart contract
async function listenForPayments() {
    console.log('Listening for ArticlePaid events...');
    micropaymentContract.on('ArticlePaid', async (buyer, articleId, amount, event) => {
        console.log(`ArticlePaid event detected!
        Buyer: ${buyer}
        Article ID: ${articleId}
        Amount: ${amount}
        Transaction Hash: ${event.transactionHash}
        `);

        try {
            // Find the user_id from the users table using their wallet address
            const [userRows] = await pool.execute('SELECT id FROM users WHERE wallet_address = ?', [buyer]);
            let userId = userRows.length > 0 ? userRows[0].id : null;

            // If the user doesn't exist, create a new entry
            if (!userId) {
                const [result] = await pool.execute('INSERT INTO users (username, wallet_address) VALUES (?, ?)', [`user_${Date.now()}`, buyer]);
                userId = result.insertId;
            }

            // Insert a record into the payments table
            await pool.execute(
                'INSERT INTO payments (user_id, article_id, transaction_hash) VALUES (?, ?, ?)',
                [userId, articleId.toString(), event.transactionHash]
            );

            console.log('Payment recorded successfully in the database.');
        } catch (error) {
            console.error('Error recording payment in the database:', error);
        }
    });
}

// Start the server and the event listener
app.listen(port, () => {
    console.log(`Server listening at http://localhost:${port}`);
    listenForPayments();
});