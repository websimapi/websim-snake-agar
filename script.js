import * as config from 'config';

const lobby = document.getElementById('lobby');
const lobbyBackground = document.getElementById('lobby-background');
const gameContainerPreview = document.getElementById('game-container-preview');
const startButton = document.getElementById('start-button');
const gameContainer = document.getElementById('game-container');
const leaderboardList = document.getElementById('leaderboard-list');
const scoreValue = document.getElementById('score-value');

// Using DOM elements for rendering instead of canvas for simplicity with multiplayer state
const gameArea = gameContainer; // Use game container directly
const previewArea = gameContainerPreview;

const room = new WebsimSocket();
let playerElements = {}; // Store DOM elements for players { clientId: { head: element, segments: [element], name: element } }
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

function getRandomColor() {
    const letters = '0123456789ABCDEF';
    let color = '#';
    for (let i = 0; i < 6; i++) {
        color += letters[Math.floor(Math.random() * 16)];
    }
    return color;
}

function updateLeaderboard() {
    leaderboardList.innerHTML = '';
    const sortedPlayers = Object.entries(room.presence)
        .filter(([id, data]) => data && data.score !== undefined)
        .sort(([, a], [, b]) => b.score - a.score)
        .slice(0, 10); // Top 10

    sortedPlayers.forEach(([id, data]) => {
        const peer = room.peers[id];
        const li = document.createElement('li');
        li.textContent = `${peer?.username || 'Player'}: ${data.score}`;
        leaderboardList.appendChild(li);
    });
}

function lerp(start, end, factor) {
    return start + (end - start) * factor;
}

function updateViewport(isLobbyPreview = false) {
    const area = isLobbyPreview ? previewArea : gameArea;
    const currentCenter = isLobbyPreview ? previewViewportCenter : currentViewportCenter;
    const targetCenter = isLobbyPreview ? previewViewportCenter : targetViewportCenter; // Lobby preview tracks a random player directly

    if (!isLobbyPreview) {
        // Smoothly move the viewport center
        currentCenter.x = lerp(currentCenter.x, targetCenter.x, config.LERP_FACTOR);
        currentCenter.y = lerp(currentCenter.y, targetCenter.y, config.LERP_FACTOR);
    }

    const scale = isLobbyPreview ? 0.2 : viewportScale; // Fixed smaller scale for preview
    const translateX = window.innerWidth / 2 - currentCenter.x * scale;
    const translateY = window.innerHeight / 2 - currentCenter.y * scale;

    area.style.width = `${config.GAME_WIDTH}px`;
    area.style.height = `${config.GAME_HEIGHT}px`;
    area.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    area.style.transformOrigin = `top left`; // Important for correct scaling and translation
}


function updateElementPosition(element, x, y, radius = 0) {
    if (!element) return;
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    if (radius > 0) {
        element.style.width = `${radius * 2}px`;
        element.style.height = `${radius * 2}px`;
        element.style.transform = `translate(-50%, -50%)`; // Center the element
    }
}

function createOrUpdatePlayerElement(clientId, data, elements, area, isPreview = false) {
    const peer = room.peers[clientId];
    const username = peer?.username || 'Player';

    if (!elements[clientId]) {
        const head = document.createElement('div');
        head.classList.add('player-dot');
        head.style.backgroundColor = data.color || 'gray'; // Use stored color
        head.style.zIndex = '5';
        area.appendChild(head);

        const name = document.createElement('div');
        name.classList.add('player-name');
        name.textContent = username;
        name.style.zIndex = '6';
        area.appendChild(name);


        elements[clientId] = { head, segments: [], name };
    }

    const playerElement = elements[clientId];
    updateElementPosition(playerElement.head, data.x, data.y, data.radius);
    playerElement.head.style.backgroundColor = data.color; // Ensure color update

    // Update name tag position less frequently if needed, or just update it here
    updateElementPosition(playerElement.name, data.x, data.y);
     if (playerElement.name.textContent !== username) {
         playerElement.name.textContent = username; // Update if username changes
     }


    // Update segments
    const segmentDistance = data.radius * config.SEGMENT_DISTANCE_FACTOR * 2; // Adjust distance based on radius
    let lastPos = { x: data.x, y: data.y };

    for (let i = 0; i < data.segments.length; i++) {
        const segmentData = data.segments[i];
        let segmentElement = playerElement.segments[i];

        if (!segmentElement) {
            segmentElement = document.createElement('div');
            segmentElement.classList.add('snake-segment');
            segmentElement.style.backgroundColor = data.color;
            segmentElement.style.zIndex = '4';
            area.appendChild(segmentElement);
            playerElement.segments[i] = segmentElement;
        }

        // Position segments behind the head/previous segment
        const angle = Math.atan2(segmentData.y - lastPos.y, segmentData.x - lastPos.x);
        const segmentX = lastPos.x - Math.cos(angle) * segmentDistance;
        const segmentY = lastPos.y - Math.sin(angle) * segmentDistance;

        updateElementPosition(segmentElement, segmentX, segmentY, data.radius); // Segments have same radius as head
        segmentElement.style.backgroundColor = data.color; // Ensure color update

        lastPos = { x: segmentX, y: segmentY }; // Update lastPos for the next segment
    }

    // Remove extra segment elements if snake shrank
    while (playerElement.segments.length > data.segments.length) {
        const removedSegment = playerElement.segments.pop();
        if (removedSegment && removedSegment.parentNode === area) {
            area.removeChild(removedSegment);
        }
    }
}

function createOrUpdateFoodElement(foodId, data, elements, area) {
    if (!elements[foodId]) {
        const element = document.createElement('div');
        element.classList.add('food-dot');
        element.style.width = `${config.FOOD_RADIUS * 2}px`;
        element.style.height = `${config.FOOD_RADIUS * 2}px`;
        element.style.transform = `translate(-50%, -50%)`; // Center the element
        area.appendChild(element);
        elements[foodId] = element;
    }
    updateElementPosition(elements[foodId], data.x, data.y);
}

function removeElement(clientId, elements, area) {
    if (elements[clientId]) {
        const { head, segments, name } = elements[clientId];
        if (head && head.parentNode === area) area.removeChild(head);
        if (name && name.parentNode === area) area.removeChild(name);
        segments.forEach(segment => {
            if (segment && segment.parentNode === area) area.removeChild(segment);
        });
        delete elements[clientId];
    }
}

function removeFoodElement(foodId, elements, area) {
    if (elements[foodId]) {
        const element = elements[foodId];
         if (element && element.parentNode === area) area.removeChild(element);
        delete elements[foodId];
    }
}

function updateGameArea(targetClientId = null, isPreview = false) {
    const currentPresence = room.presence;
    const currentRoomState = room.roomState;
    const currentElements = isPreview ? previewPlayerElements : playerElements;
    const currentFoodElements = isPreview ? previewFoodElements : foodElements;
    const area = isPreview ? previewArea : gameArea;

    const visibleClients = {};
    const visibleFood = {};

    // Update players
    for (const clientId in currentPresence) {
        const data = currentPresence[clientId];
        if (data && data.x !== undefined && data.y !== undefined && !data.dead) {
            createOrUpdatePlayerElement(clientId, data, currentElements, area, isPreview);
            visibleClients[clientId] = true;

            if (!isPreview && clientId === room.clientId) {
                // Update own score display
                scoreValue.textContent = data.score || 0;
                // Calculate target viewport center based on player position
                targetViewportCenter.x = data.x;
                targetViewportCenter.y = data.y;
                // Adjust viewport scale based on player radius (zoom out as player grows)
                const targetScale = config.VIEWPORT_SCALE_FACTOR * (config.PLAYER_INITIAL_RADIUS / Math.max(data.radius, config.PLAYER_INITIAL_RADIUS));
                viewportScale = lerp(viewportScale, Math.max(config.MIN_VIEWPORT_SCALE, Math.min(config.MAX_VIEWPORT_SCALE, targetScale)), config.LERP_FACTOR);

            } else if (isPreview && clientId === targetClientId) {
                // Update preview viewport center
                previewViewportCenter.x = data.x;
                previewViewportCenter.y = data.y;
            }
        } else {
            // Remove element if player is dead or data is missing
             removeElement(clientId, currentElements, area);
        }
    }

     // Remove elements for disconnected/dead players
    for (const clientId in currentElements) {
        if (!visibleClients[clientId]) {
            removeElement(clientId, currentElements, area);
        }
    }


    // Update food
    if (currentRoomState.food) {
        for (const foodId in currentRoomState.food) {
            const foodData = currentRoomState.food[foodId];
            if (foodData) {
                createOrUpdateFoodElement(foodId, foodData, currentFoodElements, area);
                visibleFood[foodId] = true;
            } else {
                 removeFoodElement(foodId, currentFoodElements, area); // Food was eaten
            }
        }
    }

    // Remove food elements that no longer exist in roomState
    for (const foodId in currentFoodElements) {
        if (!visibleFood[foodId]) {
            removeFoodElement(foodId, currentFoodElements, area);
        }
    }

    if (!isPreview) {
        updateLeaderboard();
    }

    // Update the viewport position and scale
    updateViewport(isPreview);
}

function gameLoop() {
    if (!gameStarted) {
         // Lobby preview loop
        if (!previewFocusClientId || !room.presence[previewFocusClientId] || room.presence[previewFocusClientId].dead) {
            const alivePlayers = Object.keys(room.presence).filter(id => room.presence[id] && !room.presence[id].dead && id !== room.clientId);
            if (alivePlayers.length > 0) {
                previewFocusClientId = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
            } else {
                 // Center preview if no players or only self
                 previewViewportCenter.x = config.GAME_WIDTH / 2;
                 previewViewportCenter.y = config.GAME_HEIGHT / 2;
                 previewFocusClientId = null;
            }
        }
        updateGameArea(previewFocusClientId, true);

    } else {
        // Actual game loop
        const playerPresence = room.presence[room.clientId];
        if (!playerPresence || playerPresence.dead) {
            // Player is dead or hasn't joined fully yet, do nothing or show respawn message
             requestAnimationFrame(gameLoop);
             return;
        }

        // Calculate direction vector towards mouse
        const screenPlayerX = window.innerWidth / 2; // Player is always at the center of the screen
        const screenPlayerY = window.innerHeight / 2;
        const angle = Math.atan2(mousePos.y - screenPlayerY, mousePos.x - screenPlayerX);

        // Calculate new position based on angle and speed
        const currentX = playerPresence.x;
        const currentY = playerPresence.y;
        const speed = config.PLAYER_SPEED * (config.PLAYER_INITIAL_RADIUS / playerPresence.radius); // Slow down as player gets bigger
        let nextX = currentX + Math.cos(angle) * speed;
        let nextY = currentY + Math.sin(angle) * speed;

        // Boundary checks
        nextX = Math.max(playerPresence.radius, Math.min(config.GAME_WIDTH - playerPresence.radius, nextX));
        nextY = Math.max(playerPresence.radius, Math.min(config.GAME_HEIGHT - playerPresence.radius, nextY));

        // Update player segments smoothly
        const newSegments = [{ x: currentX, y: currentY }, ...playerPresence.segments];
         // Keep segment count proportional to score/radius, e.g., 1 segment per 5 score points
        const targetSegmentCount = Math.floor(playerPresence.score / 5);
        while (newSegments.length > targetSegmentCount) {
            newSegments.pop();
        }


        // Send presence update
        room.updatePresence({
            x: nextX,
            y: nextY,
            segments: newSegments, // Send updated segments
            // Keep other presence data like score, radius, color etc.
             score: playerPresence.score,
             radius: playerPresence.radius,
             color: playerPresence.color,
             dead: playerPresence.dead,
        });

        // --- Collision Detection (Simplified - Server should ideally handle this) ---
        // Food collision
        if (room.roomState.food) {
            for (const foodId in room.roomState.food) {
                const foodData = room.roomState.food[foodId];
                if (foodData) {
                    const dx = nextX - foodData.x;
                    const dy = nextY - foodData.y;
                    const distance = Math.sqrt(dx * dx + dy * dy);
                    if (distance < playerPresence.radius + config.FOOD_RADIUS) {
                        // Eat food: Increase score, radius, and remove food
                        const newScore = playerPresence.score + 1;
                        const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / 5); // Radius grows with score

                        room.updatePresence({
                            score: newScore,
                            radius: newRadius,
                        });
                        room.updateRoomState({
                            food: {
                                [foodId]: null // Request server to remove food
                            }
                        });
                         // Immediately remove locally to avoid visual lag, server state will confirm
                        removeFoodElement(foodId, foodElements, gameArea);
                        if(previewFoodElements[foodId]) removeFoodElement(foodId, previewFoodElements, previewArea);

                        // Request server to spawn new food (optional, server could handle this automatically)
                        // room.updateRoomState({ addFoodRequest: true });
                    }
                }
            }
        }

         // Player collision (Simplified head-to-segment check) - Complex logic, needs careful implementation
         for (const otherId in room.presence) {
            if (otherId === room.clientId || !room.presence[otherId] || room.presence[otherId].dead) continue;

            const otherPlayer = room.presence[otherId];
            // Check collision with other player's segments
            for (const segment of otherPlayer.segments) {
                const dx = nextX - segment.x;
                const dy = nextY - segment.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                if (distance < playerPresence.radius) { // Simplified collision check
                     // Player died - request server to confirm death
                     // room.requestPresenceUpdate(room.clientId, { type: 'collision_death' });
                     // For now, just mark as dead locally and stop updates
                      console.log("Collision detected with player segment!");
                     room.updatePresence({ dead: true });
                     // Optionally show a "You died" message and return to lobby
                     // showDeathMessage();
                     // returnToLobby();
                     break; // Stop checking after collision
                }
            }
             if (playerPresence.dead) break; // Stop checking other players if already dead

             // Optional: Check collision with other player's head (larger eats smaller)
             const dxHead = nextX - otherPlayer.x;
             const dyHead = nextY - otherPlayer.y;
             const distHead = Math.sqrt(dxHead * dxHead + dyHead * dyHead);
             if (distHead < otherPlayer.radius && playerPresence.radius > otherPlayer.radius * 1.1) { // Eat smaller player (with a buffer)
                 console.log(`Eating player ${otherId}`);
                 const scoreGain = otherPlayer.score; // Gain their score
                 const newScore = playerPresence.score + scoreGain;
                 const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / 5);

                 room.updatePresence({
                     score: newScore,
                     radius: newRadius,
                 });
                 // Request the other player be marked as dead
                 room.requestPresenceUpdate(otherId, { type: 'eaten' });
             }
        }

        // Render own game view
         updateGameArea(null, false);
    }


    requestAnimationFrame(gameLoop);
}


async function initializeGame() {
    await room.initialize();

     // Initialize food if it doesn't exist (only one client should do this ideally)
    if (!room.roomState.food && Object.keys(room.peers).length <= 1) { // Rough check if first player
         const initialFood = {};
        for (let i = 0; i < config.FOOD_COUNT; i++) {
            initialFood[`food-${i}`] = {
                x: Math.random() * config.GAME_WIDTH,
                y: Math.random() * config.GAME_HEIGHT
            };
        }
        room.updateRoomState({ food: initialFood });
    }


    room.subscribePresence((currentPresence) => {
        // Update happens in the game loop via updateGameArea
        // Update leaderboard immediately when presence changes
        updateLeaderboard();
    });

    room.subscribeRoomState((currentRoomState) => {
        // Update happens in the game loop via updateGameArea
    });

     room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        const clientPresence = room.presence[room.clientId];
        if (!clientPresence || clientPresence.dead) return; // Ignore if dead

        if (updateRequest.type === 'eaten') {
             console.log(`Received eaten request from ${fromClientId}`);
            // Mark self as dead
            room.updatePresence({ dead: true });
            // Optionally show a "You were eaten" message and return to lobby
             // showEatenMessage();
             // returnToLobby();
        }
         // Handle other requests like 'damage' if implemented
    });

    // Initial setup before starting game loop
    updateLeaderboard(); // Show initial leaderboard
    gameLoop(); // Start the lobby preview loop

    // Mouse move listener for player direction
    window.addEventListener('mousemove', (event) => {
        mousePos.x = event.clientX;
        mousePos.y = event.clientY;
    });

     // Start Button Listener
    startButton.addEventListener('click', () => {
        lobby.style.display = 'none';
        gameContainer.style.display = 'block';
        gameStarted = true;

        // Initialize player state
        const startX = Math.random() * (config.GAME_WIDTH - 200) + 100; // Start away from edges
        const startY = Math.random() * (config.GAME_HEIGHT - 200) + 100;
        room.updatePresence({
            x: startX,
            y: startY,
            radius: config.PLAYER_INITIAL_RADIUS,
            score: 0,
            color: getRandomColor(),
            segments: [], // Start with no segments
            dead: false,
        });

        // Set initial viewport focus on the player
        targetViewportCenter.x = startX;
        targetViewportCenter.y = startY;
        currentViewportCenter.x = startX;
        currentViewportCenter.y = startY;
        viewportScale = config.VIEWPORT_SCALE_FACTOR;

        // Focus game container for potential keyboard inputs later
        gameContainer.focus();
    });
}

// Add a function to return to lobby (e.g., on death)
function returnToLobby() {
    gameStarted = false;
    lobby.style.display = 'block';
    gameContainer.style.display = 'none';
    // Reset local game state if needed
    previewFocusClientId = null; // Reset preview focus
     // Clear game area elements
     Object.keys(playerElements).forEach(id => removeElement(id, playerElements, gameArea));
     Object.keys(foodElements).forEach(id => removeFoodElement(id, foodElements, gameArea));
     playerElements = {};
     foodElements = {};
}

// Example usage of returnToLobby after a delay (replace console logs in collision)
function showDeathMessage(message = "You died!") {
    // Basic alert, could be replaced with a nicer UI element
    alert(message + " Returning to lobby.");
    setTimeout(returnToLobby, 1000); // Return after 1 second
}


initializeGame();

