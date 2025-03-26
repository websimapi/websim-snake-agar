import * as config from 'config';
import { room } from './network.js';
import {
    previewArea,
    previewPlayerElements,
    previewFoodElements,
    previewViewportCenter,
    updateRenderArea,
    updateLeaderboard,
    hideDeathMessage,
    clearAreaElements,
    scoreValue,
    currentViewportCenter,
    viewportScale,
    gameArea,
    playerElements,
    foodElements
} from './render.js';
import { stopGame, startGame, setupGameListeners } from './game.js'; 

// --- DOM Elements ---
export const lobby = document.getElementById('lobby');
export const lobbyBackground = document.getElementById('lobby-background');
export const startButton = document.getElementById('start-button');
export const gameUiContainer = document.getElementById('game-ui-container'); 

// --- Lobby State ---
let lobbyLoopId = null;
let previewFocusClientId = null;
let isLobbyActive = false;

/**
 * Starts the lobby view, including the background preview animation.
 */
export function showLobby() {
    lobby.style.display = 'block';
    gameUiContainer.style.display = 'none';
    hideDeathMessage(); 
    isLobbyActive = true;
    updateLeaderboard(); 

    // Reset preview focus
    previewFocusClientId = null;

    // Start lobby preview loop
    if (lobbyLoopId) cancelAnimationFrame(lobbyLoopId);
    lobbyLoopId = requestAnimationFrame(lobbyLoop);
    console.log("Lobby shown, starting preview loop.");
}

/**
 * Hides the lobby view.
 */
export function hideLobby() {
    lobby.style.display = 'none';
    gameUiContainer.style.display = 'block'; 
    isLobbyActive = false;

    // Stop lobby preview loop
    if (lobbyLoopId) {
        cancelAnimationFrame(lobbyLoopId);
        lobbyLoopId = null;
        console.log("Lobby hidden, stopping preview loop.");
    }
    // Clear preview elements to prevent them lingering
    clearAreaElements(previewArea);
}

/**
 * The animation loop for the lobby background preview.
 */
function lobbyLoop() {
    if (!isLobbyActive) return; 

    // Select a player to focus on in the preview
    if (!previewFocusClientId || !room.presence[previewFocusClientId] || room.presence[previewFocusClientId].dead) {
        const alivePlayers = Object.keys(room.presence || {}).filter(id => room.presence[id] && !room.presence[id].dead);
        if (alivePlayers.length > 0) {
            previewFocusClientId = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
        } else {
            // Center preview if no players or only dead ones
            previewViewportCenter.x = config.GAME_WIDTH / 2;
            previewViewportCenter.y = config.GAME_HEIGHT / 2;
            previewFocusClientId = null;
        }
    }

    // Render the preview area
    updateRenderArea(previewFocusClientId, true);

    // Continue the loop
    lobbyLoopId = requestAnimationFrame(lobbyLoop);
}

/**
 * Transitions the player back to the lobby state after dying or choosing to leave.
 */
export function returnToLobby() {
    stopGame(); 
    showLobby(); 

    // Reset local game-specific state that might persist
    scoreValue.textContent = '0';

    // Reset viewport for the next game start (optional, startGame resets it too)
    currentViewportCenter.x = config.GAME_WIDTH / 2;
    currentViewportCenter.y = config.GAME_HEIGHT / 2;
    viewportScale = config.VIEWPORT_SCALE_FACTOR;

    // Clear actual game area elements
     clearAreaElements(gameArea);
     playerElements = {}; 
     foodElements = {};
}

/**
 * Sets up lobby-specific event listeners, like the start button.
 */
export function setupLobbyListeners() {
    startButton.addEventListener('click', () => {
        hideLobby();
        startGame();
    });
}