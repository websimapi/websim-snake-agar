/**
 * Generates a random hex color code.
 * @returns {string} A random hex color string (e.g., '#FF5733').
 */
export function getRandomColor() {
    const letters = '0123456789ABCDEF';
    let color = '#';
    for (let i = 0; i < 6; i++) {
        color += letters[Math.floor(Math.random() * 16)];
    }
    return color;
}

/**
 * Linearly interpolates between two values.
 * @param {number} start The starting value.
 * @param {number} end The ending value.
 * @param {number} factor The interpolation factor (0.0 to 1.0).
 * @returns {number} The interpolated value.
 */
export function lerp(start, end, factor) {
    return start + (end - start) * factor;
}

/**
 * Calculates the distance between two points.
 * @param {number} x1 X-coordinate of the first point.
 * @param {number} y1 Y-coordinate of the first point.
 * @param {number} x2 X-coordinate of the second point.
 * @param {number} y2 Y-coordinate of the second point.
 * @returns {number} The distance between the two points.
 */
export function distance(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
}