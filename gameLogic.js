import * as config from 'config';
import { removeFoodElement } from './rendering'; // Import necessary rendering functions if needed (like optimistic removal)

export function calculatePlayerUpdate(playerPresence, mousePos, viewportWidth, viewportHeight) {
    if (!playerPresence || playerPresence.dead) {
        return null; // No update needed if dead or missing
    }

    // Calculate direction vector towards mouse
    const screenPlayerX = viewportWidth / 2; // Player is always at the center of the screen
    const screenPlayerY = viewportHeight / 2;
    const angle = Math.atan2(mousePos.y - screenPlayerY, mousePos.x - screenPlayerX);

    // Calculate new position based on angle and speed
    const currentX = playerPresence.x;
    const currentY = playerPresence.y;
    const speed = config.PLAYER_SPEED * (config.PLAYER_INITIAL_RADIUS / Math.max(playerPresence.radius, config.PLAYER_INITIAL_RADIUS / 2)); // Slow down as player gets bigger
    let nextX = currentX + Math.cos(angle) * speed;
    let nextY = currentY + Math.sin(angle) * speed;

    // Boundary checks
    nextX = Math.max(playerPresence.radius, Math.min(config.GAME_WIDTH - playerPresence.radius, nextX));
    nextY = Math.max(playerPresence.radius, Math.min(config.GAME_HEIGHT - playerPresence.radius, nextY));

    // Update player segments smoothly (using objects)
    const currentSegments = playerPresence.segments || {};
    const newSegments = {};
    const targetSegmentCount = Math.floor(playerPresence.score / 5); // Example: segments based on score

    // Add the head's previous position as the first segment's target
    if (targetSegmentCount > 0) {
        newSegments[0] = { x: currentX, y: currentY };
    }

    // Shift existing segments
    const currentIndices = Object.keys(currentSegments).map(Number).sort((a, b) => a - b);
    for (let i = 0; i < Math.min(currentIndices.length, targetSegmentCount - 1); i++) {
        const currentIndex = currentIndices[i];
        if (currentSegments[currentIndex]) { // Check if segment data exists
            newSegments[i + 1] = currentSegments[currentIndex];
        }
    }

    return {
        x: nextX,
        y: nextY,
        segments: newSegments,
        // Other fields remain unchanged unless modified by collisions
        score: playerPresence.score,
        radius: playerPresence.radius,
        color: playerPresence.color,
        dead: playerPresence.dead,
        deathReason: playerPresence.deathReason,
    };
}

export function checkCollisions(room, clientId, nextPresence, elements, foodElements, gameArea, previewArea) {
    if (!nextPresence || nextPresence.dead) return nextPresence; // Already dead

    const playerPresence = nextPresence; // Use the calculated next state for checks
    const nextX = playerPresence.x;
    const nextY = playerPresence.y;
    let updatedPresence = { ...playerPresence }; // Copy to modify

    // --- Food Collision ---
    if (room.roomState.food) {
        for (const foodId in room.roomState.food) {
            const foodData = room.roomState.food[foodId];
            if (foodData) {
                const dx = nextX - foodData.x;
                const dy = nextY - foodData.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                if (distance < updatedPresence.radius + config.FOOD_RADIUS) {
                    // Eat food: Increase score, radius, and remove food
                    const newScore = updatedPresence.score + config.FOOD_SCORE_VALUE;
                    const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / config.SCORE_TO_RADIUS_RATIO);

                    updatedPresence.score = newScore;
                    updatedPresence.radius = newRadius;

                    // Optimistically remove food locally & request server to remove
                    if (elements && foodElements && gameArea && previewArea) { // Check if render elements passed
                        if (foodElements[foodId]) removeFoodElement(foodId, foodElements, gameArea);
                        // No need to remove from preview elements here, rely on state sync
                    }
                    room.updateRoomState({
                        food: {
                            [foodId]: null // Request server to remove food
                        }
                    });
                    // Note: Can only eat one food per frame with this structure
                    break;
                }
            }
        }
    }

    // --- Player Collision ---
    for (const otherId in room.presence) {
        if (otherId === clientId || !room.presence[otherId] || room.presence[otherId].dead) continue;

        const otherPlayer = room.presence[otherId];
        const otherSegments = otherPlayer.segments || {};

        // Check collision with other player's segments
        for (const segment of Object.values(otherSegments)) {
             if (!segment) continue;
             const dx = nextX - segment.x;
             const dy = nextY - segment.y;
             const distance = Math.sqrt(dx * dx + dy * dy);
             if (distance < otherPlayer.radius * 0.9) { // Use other player's radius for segment check
                console.log(`Collision detected with segment of player ${otherId}!`);
                updatedPresence.dead = true;
                updatedPresence.deathReason = `Ran into ${room.peers[otherId]?.username || 'Player'}`;
                return updatedPresence; // Return immediately on death
             }
        }

        // Check collision with other player's head
        const dxHead = nextX - otherPlayer.x;
        const dyHead = nextY - otherPlayer.y;
        const distHead = Math.sqrt(dxHead * dxHead + dyHead * dyHead);

        const myRadius = updatedPresence.radius || config.PLAYER_INITIAL_RADIUS;
        const otherRadius = otherPlayer.radius || config.PLAYER_INITIAL_RADIUS;

        if (distHead < otherRadius && myRadius > otherRadius * config.EAT_RADIUS_MULTIPLIER) { // Eat smaller player
            console.log(`Eating player ${otherId}`);
            const scoreGain = Math.floor(otherPlayer.score * config.EAT_SCORE_TRANSFER_RATIO);
            const newScore = updatedPresence.score + scoreGain;
            const newRadius = config.PLAYER_INITIAL_RADIUS * Math.sqrt(1 + newScore / config.SCORE_TO_RADIUS_RATIO);

            updatedPresence.score = newScore;
            updatedPresence.radius = newRadius;

            room.requestPresenceUpdate(otherId, { type: 'eaten', by: room.peers[clientId]?.username || 'Player' });
            // Continue checking other players in case of multiple potential interactions? No, one interaction per frame is safer.
            // return updatedPresence; // Potentially return after eating? Maybe not needed.

        } else if (distHead < myRadius && otherRadius > myRadius * config.EAT_RADIUS_MULTIPLIER) { // Being eaten by larger player
            console.log(`Being eaten by player ${otherId}`);
            updatedPresence.dead = true;
            updatedPresence.deathReason = `Eaten by ${room.peers[otherId]?.username || 'Player'}`;
            return updatedPresence; // Return immediately on death

        } else if (distHead < Math.max(myRadius, otherRadius) * 0.8 && Math.abs(myRadius - otherRadius) < Math.min(myRadius, otherRadius) * (config.EAT_RADIUS_MULTIPLIER - 1)) {
             // Head-on collision between similar sized players (added buffer and relative size check)
             console.log(`Head-on collision with ${otherId}`);
             updatedPresence.dead = true;
             updatedPresence.deathReason = `Head-on collision with ${room.peers[otherId]?.username || 'Player'}`;
             // Request the other player also dies
             room.requestPresenceUpdate(otherId, { type: 'head_collision', with: room.peers[clientId]?.username || 'Player' });
             return updatedPresence; // Return immediately on death
        }
    }

    return updatedPresence; // Return the potentially updated presence
}

// Function to handle initialization of player state when starting
export function initializePlayerState() {
    const startX = Math.random() * (config.GAME_WIDTH - 200) + 100; // Start away from edges
    const startY = Math.random() * (config.GAME_HEIGHT - 200) + 100;
    return {
        x: startX,
        y: startY,
        radius: config.PLAYER_INITIAL_RADIUS,
        score: 0,
        color: getRandomColor(),
        segments: {}, // Start with empty object for segments
        dead: false,
        deathReason: null,
    };
}

// Function to handle food spawning (simplified, might need refinement for server authority)
export function initializeRoomFood(room) {
     if (!room.roomState.food) { // Check if food exists
         // Rough check: Only let one client initialize food. This is prone to race conditions.
         // A better approach is server-side initialization or a lock mechanism.
         const playerIds = Object.keys(room.peers);
         if (playerIds.length === 0 || room.clientId === playerIds.sort()[0]) { // Example: lowest clientId initializes
             console.log("Initializing room food...");
             const initialFood = {};
             for (let i = 0; i < config.FOOD_COUNT; i++) {
                 initialFood[`food-${Date.now()}-${i}`] = { // More unique ID
                     x: Math.random() * config.GAME_WIDTH,
                     y: Math.random() * config.GAME_HEIGHT
                 };
             }
             room.updateRoomState({ food: initialFood });
         }
     } else {
         // Check food count and replenish if needed (again, ideally server-side)
         const currentFoodCount = Object.keys(room.roomState.food).length;
         if (currentFoodCount < config.FOOD_COUNT * 0.5) { // Example threshold
             const playerIds = Object.keys(room.peers);
             if (playerIds.length > 0 && room.clientId === playerIds.sort()[0]) { // Same client replenishes
                  console.log("Replenishing food...");
                  const foodToAdd = {};
                  const needed = config.FOOD_COUNT - currentFoodCount;
                  for (let i = 0; i < needed; i++) {
                      foodToAdd[`food-${Date.now()}-${i}`] = {
                          x: Math.random() * config.GAME_WIDTH,
                          y: Math.random() * config.GAME_HEIGHT
                      };
                  }
                  // Use updateRoomState to merge new food
                  room.updateRoomState({ food: { ...room.roomState.food, ...foodToAdd } });
             }
         }
     }
}

// Helper function moved here
function getRandomColor() {
    const letters = '0123456789ABCDEF';
    let color = '#';
    for (let i = 0; i < 6; i++) {
        color += letters[Math.floor(Math.random() * 16)];
    }
    return color;
}