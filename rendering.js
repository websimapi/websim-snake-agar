import * as config from 'config';

// --- Helper Functions ---

function lerp(start, end, factor) {
    return start + (end - start) * factor;
}

function updateElementPosition(element, x, y, radius = 0) {
    if (!element) return;
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    if (radius > 0) {
        element.style.width = `${radius * 2}px`;
        element.style.height = `${radius * 2}px`;
        element.style.transform = `translate(-50%, -50%)`; // Center the element
    } else {
        // For elements without radius (like names), ensure transform is correct
        // If names are positioned relative to head, this might need adjustment
         element.style.transform = `translate(-50%, -150%)`; // Example for name tags
    }
}


// --- Element Creation/Update ---

function createOrUpdatePlayerElement(clientId, data, elements, area, peerInfo) {
    const username = peerInfo?.username || 'Player';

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

        elements[clientId] = { head, segments: {}, name }; // Use object for segments elements
    }

    const playerElement = elements[clientId];
    updateElementPosition(playerElement.head, data.x, data.y, data.radius);
    playerElement.head.style.backgroundColor = data.color; // Ensure color update

    // Update name tag position
    updateElementPosition(playerElement.name, data.x, data.y - data.radius - 5); // Position above head
    if (playerElement.name.textContent !== username) {
        playerElement.name.textContent = username; // Update if username changes
    }

    // Update segments (using object)
    const segmentDistance = data.radius * config.SEGMENT_DISTANCE_FACTOR * 2; // Adjust distance based on radius
    let lastPos = { x: data.x, y: data.y };
    const segmentData = data.segments || {}; // Ensure segments is an object
    const segmentIndices = Object.keys(segmentData).sort((a, b) => parseInt(a) - parseInt(b)); // Get sorted indices

    const visibleSegmentIndices = new Set();

    for (let i = 0; i < segmentIndices.length; i++) {
        const index = segmentIndices[i];
        const segmentPosData = segmentData[index];
        if (!segmentPosData) continue; // Skip if data is missing (might happen during sync)

        let segmentElement = playerElement.segments[index];
        visibleSegmentIndices.add(index);

        if (!segmentElement) {
            segmentElement = document.createElement('div');
            segmentElement.classList.add('snake-segment');
            segmentElement.style.backgroundColor = data.color;
            segmentElement.style.zIndex = '4';
            area.appendChild(segmentElement);
            playerElement.segments[index] = segmentElement;
        }

        // Position segments smoothly behind the head/previous segment
        // Calculate target position based on last known good position
        const targetX = segmentPosData.x;
        const targetY = segmentPosData.y;
        // Lerp segment position for smoother movement? Or just set directly? Start with direct.
        // updateElementPosition(segmentElement, targetX, targetY, data.radius);

        // Alternative: Position segments trailing behind based on distance
         const angle = Math.atan2(segmentPosData.y - lastPos.y, segmentPosData.x - lastPos.x);
         const segmentX = lastPos.x - Math.cos(angle) * segmentDistance * 0.8; // Slightly closer trail
         const segmentY = lastPos.y - Math.sin(angle) * segmentDistance * 0.8;

         updateElementPosition(segmentElement, segmentX, segmentY, data.radius * 0.9); // Segments slightly smaller

        segmentElement.style.backgroundColor = data.color; // Ensure color update

        lastPos = { x: segmentX, y: segmentY }; // Update lastPos for the next segment
    }

    // Remove extra segment elements if snake shrank
    for (const index in playerElement.segments) {
        if (!visibleSegmentIndices.has(index)) {
            const removedSegment = playerElement.segments[index];
            if (removedSegment && removedSegment.parentNode === area) {
                area.removeChild(removedSegment);
            }
            delete playerElement.segments[index];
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

// --- Element Removal ---

export function removeElement(clientId, elements, area) {
    if (elements[clientId]) {
        const { head, segments, name } = elements[clientId];
        if (head && head.parentNode === area) area.removeChild(head);
        if (name && name.parentNode === area) area.removeChild(name);
        // Iterate over object keys for segments
        Object.values(segments).forEach(segment => {
            if (segment && segment.parentNode === area) area.removeChild(segment);
        });
        delete elements[clientId];
    }
}

export function removeFoodElement(foodId, elements, area) {
    if (elements[foodId]) {
        const element = elements[foodId];
        if (element && element.parentNode === area) area.removeChild(element);
        delete elements[foodId];
    }
}

// --- Viewport ---

export function updateViewport(area, currentCenter, targetCenter, scale, isLobbyPreview = false) {
    if (!isLobbyPreview) {
        // Smoothly move the viewport center
        currentCenter.x = lerp(currentCenter.x, targetCenter.x, config.LERP_FACTOR);
        currentCenter.y = lerp(currentCenter.y, targetCenter.y, config.LERP_FACTOR);
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const translateX = viewportWidth / 2 - currentCenter.x * scale;
    const translateY = viewportHeight / 2 - currentCenter.y * scale;

    area.style.width = `${config.GAME_WIDTH}px`;
    area.style.height = `${config.GAME_HEIGHT}px`;
    area.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    area.style.transformOrigin = `top left`; // Important for correct scaling and translation
}

// --- Main Rendering Function ---

export function updateGameArea(room, elements, foodElements, area, targetClientId = null, isPreview = false) {
    const currentPresence = room.presence;
    const currentRoomState = room.roomState;
    const currentPeers = room.peers;

    const visibleClients = {};
    const visibleFood = {};

    // Update players
    for (const clientId in currentPresence) {
        const data = currentPresence[clientId];
        if (data && data.x !== undefined && data.y !== undefined && !data.dead) {
            createOrUpdatePlayerElement(clientId, data, elements, area, currentPeers[clientId]);
            visibleClients[clientId] = true;
        } else {
            // Remove element if player is dead or data is missing
            removeElement(clientId, elements, area);
        }
    }

    // Remove elements for disconnected/dead players
    for (const clientId in elements) {
        if (!visibleClients[clientId]) {
            removeElement(clientId, elements, area);
        }
    }

    // Update food
    if (currentRoomState.food) {
        for (const foodId in currentRoomState.food) {
            const foodData = currentRoomState.food[foodId];
            if (foodData) {
                createOrUpdateFoodElement(foodId, foodData, foodElements, area);
                visibleFood[foodId] = true;
            } else {
                removeFoodElement(foodId, foodElements, area); // Food was eaten
            }
        }
    }

    // Remove food elements that no longer exist in roomState
    for (const foodId in foodElements) {
        if (!visibleFood[foodId]) {
            removeFoodElement(foodId, foodElements, area);
        }
    }
}

export function updateLeaderboard(room, leaderboardList) {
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

// Function to show death message - kept here as it's UI related
export function showDeathMessage(message = "You died!", onRespawnClick) {
    // Avoid showing multiple messages
    if (document.querySelector('#death-message')) return;

    const deathDiv = document.createElement('div');
    deathDiv.id = 'death-message';
    deathDiv.innerHTML = `
        <h2>${message}</h2>
        <button id="respawn-button">Back to Lobby</button>
    `;
    document.body.appendChild(deathDiv);

    const respawnButton = document.getElementById('respawn-button');
    respawnButton.onclick = onRespawnClick;
}