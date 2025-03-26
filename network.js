import * as config from 'config';
import { updateLeaderboard } from './render.js';
import { handleGameDeath } from './game.js'; // Import function to handle death logic

export const room = new WebsimSocket();

let isRoomInitialized = false;

/**
 * Initializes the connection to the Websim room and sets up subscriptions.
 */
export async function initializeNetwork() {
    if (isRoomInitialized) return;

    try {
        await room.initialize();
        isRoomInitialized = true;
        console.log("Websim room initialized. Client ID:", room.clientId);

        setupSubscriptions();
        initializeRoomState();

    } catch (error) {
        console.error("Failed to initialize Websim room:", error);
        // TODO: Show error message to user?
    }
}

/**
 * Sets up subscriptions to room state, presence, and update requests.
 */
function setupSubscriptions() {
    room.subscribePresence((currentPresence) => {
        // Presence updates are mainly handled by the render loop.
        // Update leaderboard immediately when presence changes.
        updateLeaderboard();
    });

    room.subscribeRoomState((currentRoomState) => {
        // Room state updates (like food) are handled by the render loop.
        // Could potentially handle spawning new food here if needed.
    });

    room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
        const clientPresence = room.presence[room.clientId];
        if (!clientPresence || clientPresence.dead) return; // Ignore if already dead

        console.log(`Received presence update request from ${fromClientId}:`, updateRequest);

        switch (updateRequest.type) {
            case 'eaten': {
                const eaterName = updateRequest.by || 'Player';
                const deathReason = `Eaten by ${eaterName}`;
                // Update own presence to be dead
                room.updatePresence({ dead: true, deathReason: deathReason });
                // Trigger game-specific death handling (e.g., showing message)
                handleGameDeath(deathReason);
                break;
            }
            case 'head_collision': {
                 const otherPlayerName = updateRequest.with || 'Player';
                 const deathReason = `Head-on collision with ${otherPlayerName}`;
                // Update own presence to be dead
                room.updatePresence({ dead: true, deathReason: deathReason });
                 // Trigger game-specific death handling
                 handleGameDeath(deathReason);
                break;
            }
            // Handle other potential request types like 'damage' if implemented later
            default:
                console.warn(`Received unknown presence update request type: ${updateRequest.type}`);
        }
    });

     // Subscribe to peer changes (joins/leaves) - useful for leaderboard updates too
     room.subscribePeers(() => {
        updateLeaderboard();
     });
}

/**
 * Initializes the room state, primarily for spawning initial food.
 * This should ideally be handled more robustly server-side or with a lock.
 */
function initializeRoomState() {
    // Basic check: if food state doesn't exist and this client might be the first one.
    // This is prone to race conditions but works for a simple demo.
    // A better approach would use a server-side initialization or a distributed lock.
     setTimeout(() => { // Add a small delay to allow peers list to populate
        if (!room.roomState.food && Object.keys(room.peers).length <= 1 && room.clientId === Object.keys(room.peers).sort()[0]) {
            console.log("Initializing food state...");
            const initialFood = {};
            for (let i = 0; i < config.FOOD_COUNT; i++) {
                const foodId = `food-${Date.now()}-${i}`; // More unique ID
                initialFood[foodId] = {
                    x: Math.random() * config.GAME_WIDTH,
                    y: Math.random() * config.GAME_HEIGHT
                };
            }
            room.updateRoomState({ food: initialFood });
        }
     }, 1000); // Delay allows time for peers list to potentially update
}

/**
 * Spawns a single new food item at a random location.
 * Can be called when food count drops below a threshold.
 */
export function spawnFood() {
    if (!isRoomInitialized) return;
    const foodId = `food-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    room.updateRoomState({
        food: {
            [foodId]: {
                x: Math.random() * config.GAME_WIDTH,
                y: Math.random() * config.GAME_HEIGHT
            }
        }
    });
}