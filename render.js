import * as config from 'config';
import { lerp } from './utils.js';
import { room } from './network.js'; // Import room to access peers

// --- DOM Elements ---
export const gameContainer = document.getElementById('game-container');
export const gameArea = gameContainer; // Use game container directly
export const previewArea = document.getElementById('game-container-preview');
export const scoreValue = document.getElementById('score-value');
export const leaderboardList = document.getElementById('leaderboard-list');

// --- Element Storage ---
export let playerElements = {}; // Store DOM elements for players { clientId: { head: element, segments: {}, name: element } }
export let foodElements = {}; // Store DOM elements for food { foodId: element }
export let previewPlayerElements = {}; // Store DOM elements for players in the preview
export let previewFoodElements = {}; // Store DOM elements for food in the preview

// --- Viewport State ---
export let targetViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };
export let currentViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };
export let viewportScale = config.VIEWPORT_SCALE_FACTOR;
export let previewViewportCenter = { x: config.GAME_WIDTH / 2, y: config.GAME_HEIGHT / 2 };

/**
 * Sets the global viewport scale.
 * @param {number} newScale The new scale value.
 */
export function setViewportScale(newScale) {
    viewportScale = newScale;
}

/**
 * Updates the position and optionally size/transform of a DOM element.
 * @param {HTMLElement} element The element to update.
 * @param {number} x The target x-coordinate (center).
 * @param {number} y The target y-coordinate (center).
 * @param {number} [radius=0] The radius for sizing (optional).
 */
function updateElementPosition(element, x, y, radius = 0) {
    if (!element) return;
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    if (radius > 0) {
        element.style.width = `${radius * 2}px`;
        element.style.height = `${radius * 2}px`;
    }
    // Always apply translate(-50%, -50%) for center positioning
    element.style.transform = `translate(-50%, -50%)`;
}

// --- Element Creation/Update Functions ---

/**
 * Creates or updates the DOM elements for a player (head, segments, name).
 * @param {string} clientId The player's client ID.
 * @param {object} data The player's presence data.
 * @param {object} elements The collection of player elements (e.g., playerElements).
 * @param {HTMLElement} area The container element (gameArea or previewArea).
 * @param {boolean} [isPreview=false] Whether this is for the lobby preview.
 */
export function createOrUpdatePlayerElement(clientId, data, elements, area, isPreview = false) {
    const peer = room?.peers[clientId]; // Use optional chaining as room might not be fully ready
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
    const segmentDistance = data.radius * config.SEGMENT_DISTANCE_FACTOR; // Adjust distance based on radius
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

        // Position segments using segment data directly (more accurate)
        updateElementPosition(segmentElement, segmentPosData.x, segmentPosData.y, data.radius * 0.9); // Segments slightly smaller
        segmentElement.style.backgroundColor = data.color; // Ensure color update

        lastPos = { x: segmentPosData.x, y: segmentPosData.y }; // Update lastPos based on actual segment data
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

/**
 * Creates or updates a food DOM element.
 * @param {string} foodId The food item's ID.
 * @param {object} data The food item's data (x, y).
 * @param {object} elements The collection of food elements (e.g., foodElements).
 * @param {HTMLElement} area The container element.
 */
export function createOrUpdateFoodElement(foodId, data, elements, area) {
    if (!elements[foodId]) {
        const element = document.createElement('div');
        element.classList.add('food-dot');
        element.style.width = `${config.FOOD_RADIUS * 2}px`;
        element.style.height = `${config.FOOD_RADIUS * 2}px`;
        // Transform is set in updateElementPosition
        area.appendChild(element);
        elements[foodId] = element;
    }
    updateElementPosition(elements[foodId], data.x, data.y);
}

// --- Element Removal Functions ---

/**
 * Removes all DOM elements associated with a player.
 * @param {string} clientId The player's client ID.
 * @param {object} elements The collection of player elements.
 * @param {HTMLElement} area The container element.
 */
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

/**
 * Removes a food DOM element.
 * @param {string} foodId The food item's ID.
 * @param {object} elements The collection of food elements.
 * @param {HTMLElement} area The container element.
 */
export function removeFoodElement(foodId, elements, area) {
    if (elements[foodId]) {
        const element = elements[foodId];
        if (element && element.parentNode === area) area.removeChild(element);
        delete elements[foodId];
    }
}

// --- Leaderboard ---

/**
 * Updates the leaderboard display in the lobby/game.
 */
export function updateLeaderboard() {
    leaderboardList.innerHTML = '';
    if (!room || !room.presence || !room.peers) return; // Guard against missing data

    const sortedPlayers = Object.entries(room.presence)
        .filter(([id, data]) => data && data.score !== undefined && !data.dead) // Filter out dead players
        .sort(([, a], [, b]) => b.score - a.score)
        .slice(0, 10); // Top 10

    sortedPlayers.forEach(([id, data]) => {
        const peer = room.peers[id];
        const li = document.createElement('li');
        li.textContent = `${peer?.username || 'Player'}: ${data.score}`;
        // Highlight own player?
        if (id === room.clientId) {
            li.style.fontWeight = 'bold';
            li.style.color = '#33aaff';
        }
        leaderboardList.appendChild(li);
    });
}

// --- Viewport ---

/**
 * Updates the main game or lobby preview viewport transformation (pan and zoom).
 * @param {boolean} [isLobbyPreview=false] If true, updates the preview viewport.
 */
export function updateViewport(isLobbyPreview = false) {
    const area = isLobbyPreview ? previewArea : gameArea;
    const currentCenter = isLobbyPreview ? previewViewportCenter : currentViewportCenter;
    const targetCenter = isLobbyPreview ? previewViewportCenter : targetViewportCenter;

    // Smoothly move the viewport center
    currentCenter.x = lerp(currentCenter.x, targetCenter.x, config.LERP_FACTOR);
    currentCenter.y = lerp(currentCenter.y, targetCenter.y, config.LERP_FACTOR);

    const scale = isLobbyPreview ? config.PREVIEW_VIEWPORT_SCALE : viewportScale;
    const containerWidth = isLobbyPreview ? previewArea.clientWidth : window.innerWidth;
    const containerHeight = isLobbyPreview ? previewArea.clientHeight : window.innerHeight;

    // Calculate translation to center the currentViewportCenter in the container
    const translateX = containerWidth / 2 - currentCenter.x * scale;
    const translateY = containerHeight / 2 - currentCenter.y * scale;

    // Apply scale first, then translate for correct centering
    area.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    area.style.transformOrigin = `top left`; // Keep this for consistency
    area.style.width = `${config.GAME_WIDTH}px`; // Ensure game area retains its logical size
    area.style.height = `${config.GAME_HEIGHT}px`;
}

/**
 * Updates the rendering of the entire game area (players, food).
 * @param {string|null} [targetClientId=null] Client ID to focus on (used for preview).
 * @param {boolean} [isPreview=false] True if rendering the lobby preview.
 */
export function updateRenderArea(targetClientId = null, isPreview = false) {
    const currentPresence = room?.presence || {};
    const currentRoomState = room?.roomState || {};
    const currentElements = isPreview ? previewPlayerElements : playerElements;
    const currentFoodElements = isPreview ? previewFoodElements : foodElements;
    const area = isPreview ? previewArea : gameArea;

    const visibleClients = {};
    const visibleFood = {};

    // Update players
    for (const clientId in currentPresence) {
        const data = currentPresence[clientId];
        // Ensure data exists and player is not dead before rendering
        if (data && data.x !== undefined && data.y !== undefined && !data.dead) {
            createOrUpdatePlayerElement(clientId, data, currentElements, area, isPreview);
            visibleClients[clientId] = true;

            if (!isPreview && clientId === room.clientId) {
                // Update own score display
                scoreValue.textContent = data.score || 0;
                // Update target viewport center to follow the player
                targetViewportCenter.x = data.x;
                targetViewportCenter.y = data.y;
                // Adjust viewport scale based on player radius (zoom out as player grows)
                const targetScale = config.VIEWPORT_SCALE_FACTOR * (config.PLAYER_INITIAL_RADIUS / Math.max(data.radius, config.PLAYER_INITIAL_RADIUS));
                viewportScale = lerp(viewportScale, Math.max(config.MIN_VIEWPORT_SCALE, Math.min(config.MAX_VIEWPORT_SCALE, targetScale)), config.LERP_FACTOR);
            } else if (isPreview && clientId === targetClientId) {
                // Update preview viewport center to follow the target player
                previewViewportCenter.x = data.x;
                previewViewportCenter.y = data.y;
            }
        } else {
            // Remove element if player is dead or data is missing/invalid
            removeElement(clientId, currentElements, area);
        }
    }

    // Remove elements for disconnected/dead players not caught above
    for (const clientId in currentElements) {
        if (!visibleClients[clientId]) {
            removeElement(clientId, currentElements, area);
        }
    }

    // Update food
    const foodState = currentRoomState.food || {};
    for (const foodId in foodState) {
        const foodData = foodState[foodId];
        if (foodData) { // Check if foodData is not null/undefined
            createOrUpdateFoodElement(foodId, foodData, currentFoodElements, area);
            visibleFood[foodId] = true;
        } else {
            // Food is null in roomState, means it was eaten
            removeFoodElement(foodId, currentFoodElements, area);
        }
    }

    // Remove food elements that no longer exist in roomState
    for (const foodId in currentFoodElements) {
        if (!visibleFood[foodId]) {
            removeFoodElement(foodId, currentFoodElements, area);
        }
    }

    // Update the viewport position and scale
    updateViewport(isPreview);
}

// --- Death Message ---
let deathMessageElement = null; // Track the death message element

/**
 * Shows the death message overlay.
 * @param {string} message The reason for death.
 * @param {function} onRespawn Callback function when the respawn button is clicked.
 */
export function showDeathMessage(message = "You died!", onRespawn) {
    // Avoid showing multiple messages
    if (deathMessageElement && deathMessageElement.parentNode) return;

    deathMessageElement = document.createElement('div');
    deathMessageElement.id = 'death-message';
    deathMessageElement.innerHTML = `
        <h2>${message}</h2>
        <button id="respawn-button">Back to Lobby</button>
    `;
    document.body.appendChild(deathMessageElement);

    const respawnButton = document.getElementById('respawn-button');
    respawnButton.onclick = () => {
        hideDeathMessage();
        if (onRespawn) {
            onRespawn();
        }
    };
}

/**
 * Removes the death message overlay from the DOM.
 */
export function hideDeathMessage() {
    if (deathMessageElement && deathMessageElement.parentNode) {
        deathMessageElement.parentNode.removeChild(deathMessageElement);
    }
    deathMessageElement = null;
}

/**
 * Cleans up all player and food elements from a given area.
 * Also clears the corresponding element tracking objects.
 * @param {HTMLElement} area The container element (gameArea or previewArea).
 */
export function clearAreaElements(area) {
    const elementsToRemove = area.querySelectorAll('.player-dot, .snake-segment, .player-name, .food-dot');
    elementsToRemove.forEach(el => {
        if (el.parentNode === area) { // Ensure element is still a child before removing
            area.removeChild(el);
        }
    });

    const clearObject = (obj) => {
        for (const key in obj) {
            if (Object.hasOwnProperty.call(obj, key)) {
                delete obj[key];
            }
        }
    };

    if (area === gameArea) {
        clearObject(playerElements);
        clearObject(foodElements);
    } else if (area === previewArea) {
        clearObject(previewPlayerElements);
        clearObject(previewFoodElements);
    }
}