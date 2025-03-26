import { initializeNetwork } from './network.js';
import { setupGameListeners } from './game.js';
import { showLobby, setupLobbyListeners } from './lobby.js';
import { updateLeaderboard } from './render.js'; // Import for initial call

/**
 * Main initialization function for the application.
 */
async function main() {
    console.log("Initializing Snake Agar...");

    // Setup listeners that bridge UI and game logic
    setupLobbyListeners(); // e.g., Start button
    setupGameListeners(); // e.g., Mouse movement

    // Initialize network connection and subscriptions
    await initializeNetwork();

    // Initial UI state
    updateLeaderboard(); // Show initial leaderboard data if available
    showLobby(); // Start by showing the lobby

    console.log("Initialization complete. Lobby is active.");
}

// Start the application
main();