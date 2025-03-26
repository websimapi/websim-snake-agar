import * as config from 'config';
import { updateGameArea, updateViewport, updateLeaderboard, showDeathMessage, removeElement, removeFoodElement, lerp } from './rendering';
import { calculatePlayerUpdate, checkCollisions, initializePlayerState, initializeRoomFood } from './gameLogic';

// --- DOM Elements ---
const lobby = document.getElementById('lobby');
const lobbyBackground = document.getElementById('lobby-background');
const gameContainerPreview = document.getElementById('game-container-preview');
const startButton = document.getElementById('start-button');
const gameContainer = document.getElementById('game-container');
const leaderboardList = document.getElementById('leaderboard-list');
const scoreValue = document.getElementById('score-value');
const scoreDisplay = document.getElementById('score');

// --- Game State ---
const room = new WebsimSocket();
let playerElements = {}; // Store DOM elements for players { clientId: { head: element, segments: {}, name: element } }
let foodElements = {}; // Store DOM elements for food { foodId: element }
let previewPlayerElements = {}; // Store DOM elements for players in the preview
let previewFoodElements = {}; // Store DOM elements for food in the preview

let mousePos = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let targetViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };
let currentViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };
let viewportScale = config.VIEWPORT_SCALE_FACTOR;

let previewViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };
let previewFocusClientId = null;
let gameStarted = false;
let animationFrameId = null;

// --- Initialization and Lobby ---

async function initializeGame() {
    await room.initialize();

    // Subscribe to presence updates
    room.subscribePresence((currentPresence) => {
        // Update leaderboard whenever presence changes
        if (!gameStarted) { // Only update lobby leaderboard if in lobby
             updateLeaderboard(room, leaderboardList);
        }
        // Check if preview focus client is still valid
        if (!gameStarted && previewFocusClientId && (!currentPresence[previewFocusClientId] || currentPresence[previewFocusClientId].dead)) {
            previewFocusClientId = null; // Reset focus if target disconnects or dies
        }
        // Handle potential food initialization/replenishment based on peer changes
        initializeRoomFood(room);
    });

    // Subscribe to room state updates (mainly for food)
    room.subscribeRoomState((currentRoomState) => {
        // Render updates happen in the game loop
        // Check for food initialization needs if state is empty initially
         initializeRoomFood(room);
    });

    // Subscribe to presence update requests (e.g., getting eaten)
    room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        const clientPresence = room.presence[room.clientId];
        if (!clientPresence || clientPresence.dead) return; // Ignore if dead

        if (updateRequest.type === 'eaten') {
            console.log(`Received eaten request from ${fromClientId}`);
            const eaterName = updateRequest.by || 'Player';
            room.updatePresence({ dead: true, deathReason: `Eaten by ${eaterName}` });
        } else if (updateRequest.type === 'head_collision') {
            console.log(`Received head collision request from ${fromClientId}`);
            const otherPlayerName = updateRequest.with || 'Player';
            room.updatePresence({ dead: true, deathReason: `Head-on collision with ${otherPlayerName}` });
        }
    });

    // Initial setup
    updateLeaderboard(room, leaderboardList);
    initializeRoomFood(room); // Try initializing food state early
    gameLoop(); // Start the lobby preview loop

    // --- Event Listeners ---
    window.addEventListener('mousemove', (event) => {
        mousePos.x = event.clientX;
        mousePos.y = event.clientY;
    });

    startButton.addEventListener('click', startGame);
}

function startGame() {
    // Remove death message if it exists
    const deathMsg = document.querySelector('#death-message');
    if (deathMsg) deathMsg.remove();

    lobby.style.display = 'none';
    gameContainer.style.display = 'block';
    scoreDisplay.style.display = 'block'; // Show score display
    gameStarted = true;

    // Initialize player state
    const initialState = initializePlayerState();
    room.updatePresence(initialState);

    // Set initial viewport focus on the player
    targetViewportCenter.x = initialState.x;
    targetViewportCenter.y = initialState.y;
    currentViewportCenter.x = initialState.x; // Snap viewport immediately
    currentViewportCenter.y = initialState.y;
    viewportScale = config.VIEWPORT_SCALE_FACTOR; // Reset scale

    // Focus game container (optional)
    // gameContainer.focus();

    // Ensure game loop continues if it was stopped
    if (!animationFrameId) {
        gameLoop();
    }
}

function returnToLobby() {
    gameStarted = false;
    lobby.style.display = 'block';
    gameContainer.style.display = 'none';
    scoreDisplay.style.display = 'none'; // Hide score display

    // Reset local game state for lobby
    previewFocusClientId = null; // Reset preview focus

    // Clear main game area elements (players and food)
    for (const id in playerElements) {
        removeElement(id, playerElements, gameContainer);
    }
    for (const id in foodElements) {
        removeFoodElement(id, foodElements, gameContainer);
    }
    playerElements = {};
    foodElements = {};

    // Reset score display
    scoreValue.textContent = '0';

    // Ensure death message is removed
    const deathMsg = document.querySelector('#death-message');
    if (deathMsg) deathMsg.remove();

    // Reset viewport for lobby preview (or let preview loop handle it)
    // currentViewportCenter.x = config.GAME_WIDTH / 2;
    // currentViewportCenter.y = config.GAME_HEIGHT / 2;
    // viewportScale = config.VIEWPORT_SCALE_FACTOR;

    // Update lobby leaderboard
    updateLeaderboard(room, leaderboardList);

    // Restart game loop for lobby preview if it stopped
     if (!animationFrameId) {
        gameLoop();
     }
}

// --- Game Loop ---

function gameLoop() {
    animationFrameId = requestAnimationFrame(gameLoop); // Request next frame

    if (!gameStarted) {
        // --- Lobby Preview Loop ---
        if (!previewFocusClientId || !room.presence[previewFocusClientId] || room.presence[previewFocusClientId].dead) {
            const alivePlayers = Object.keys(room.presence).filter(id => room.presence[id] && !room.presence[id].dead); // Include self if alive? No, focus others.
            if (alivePlayers.length > 0) {
                previewFocusClientId = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
            } else {
                // Center preview if no other players
                previewViewportCenter.x = config.GAME_WIDTH / 2;
                previewViewportCenter.y = config.GAME_HEIGHT / 2;
                previewFocusClientId = null;
            }
        }

        // Update preview viewport target if focused
        if (previewFocusClientId && room.presence[previewFocusClientId]) {
             previewViewportCenter.x = room.presence[previewFocusClientId].x;
             previewViewportCenter.y = room.presence[previewFocusClientId].y;
        }

        // Render the preview
        updateGameArea(room, previewPlayerElements, previewFoodElements, gameContainerPreview, previewFocusClientId, true);
        updateViewport(gameContainerPreview, previewViewportCenter, previewViewportCenter, 0.2, true); // Use fixed preview scale

    } else {
        // --- Actual Game Loop ---
        const playerPresence = room.presence[room.clientId];

        if (!playerPresence || playerPresence.dead) {
            // Player is dead or hasn't joined fully yet
            if (playerPresence && playerPresence.dead && !document.querySelector('#death-message')) {
                showDeathMessage(playerPresence.deathReason || "You died!", () => {
                     // Send presence update to ensure others see us as 'not dead' before returning to lobby
                     // Or just let the start button reset the state. Simpler: just return.
                    // room.updatePresence({ dead: false, x: -1000, y: -1000, segments: {}, score: 0, radius: config.PLAYER_INITIAL_RADIUS });
                    returnToLobby();
                });
                // Stop the game loop updates when dead message is shown? Maybe keep rendering view.
            }
            // Render the game view even when dead, focused on death location? Or last known good?
            // Keep viewport centered on last position for now
            targetViewportCenter.x = playerPresence?.x || currentViewportCenter.x;
            targetViewportCenter.y = playerPresence?.y || currentViewportCenter.y;
             // Render game state without moving self
            updateGameArea(room, playerElements, foodElements, gameContainer, null, false);
            updateViewport(gameContainer, currentViewportCenter, targetViewportCenter, viewportScale, false);

            // No further updates needed if dead
            return;
        }

        // Remove death message if player is alive (e.g., admin reset?)
        const deathMsg = document.querySelector('#death-message');
        if (deathMsg) deathMsg.remove();


        // 1. Calculate next player state based on input
        const nextPresence = calculatePlayerUpdate(playerPresence, mousePos, window.innerWidth, window.innerHeight);

        if (nextPresence) {
            // 2. Check for collisions based on the calculated next state
            const finalPresence = checkCollisions(room, room.clientId, nextPresence, playerElements, foodElements, gameContainer, gameContainerPreview); // Pass render elements for optimistic updates

            // 3. Send the final presence update
            // Only send if something actually changed or if it's time to send an update
            // For simplicity, send every frame for now. Add throttling later if needed.
            room.updatePresence(finalPresence);

             // Update UI elements based on the final state *before* rendering all
             scoreValue.textContent = finalPresence.score || 0;

             // Update viewport target and scale based on the *final* state for this frame
             targetViewportCenter.x = finalPresence.x;
             targetViewportCenter.y = finalPresence.y;
             const targetScale = config.VIEWPORT_SCALE_FACTOR * (config.PLAYER_INITIAL_RADIUS / Math.max(finalPresence.radius, config.PLAYER_INITIAL_RADIUS));
             const lerpedScale = currentViewportCenter.x === finalPresence.x // Lerp only if not snapping
                 ? lerp(viewportScale, Math.max(config.MIN_VIEWPORT_SCALE, Math.min(config.MAX_VIEWPORT_SCALE, targetScale)), config.LERP_FACTOR)
                 : Math.max(config.MIN_VIEWPORT_SCALE, Math.min(config.MAX_VIEWPORT_SCALE, targetScale));
            viewportScale = lerpedScale;

        } else {
            // If calculatePlayerUpdate returns null (e.g. dead before calc), just set viewport target
             targetViewportCenter.x = playerPresence.x;
             targetViewportCenter.y = playerPresence.y;
        }


        // 4. Render the complete game state (all players, food)
        updateGameArea(room, playerElements, foodElements, gameContainer, null, false);

        // 5. Update the viewport transform
        updateViewport(gameContainer, currentViewportCenter, targetViewportCenter, viewportScale, false);
    }
}

// --- Start ---
initializeGame();