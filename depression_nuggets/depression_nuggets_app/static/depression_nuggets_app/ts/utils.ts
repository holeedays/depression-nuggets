import * as THREE from "three";

// standard clamp fn
export function clamp(value: number, min: number, max: number) {
    return Math.max(Math.min(value, max), min);
}
// gets the velocity to go from prev pos to new pos, scaled to the given time frame
export function getVelocity(
    prevPos: THREE.Vector3, 
    newPos: THREE.Vector3,
    timeDelta: number
): THREE.Vector3 {
    // get the vector pointing from the prev pos to the new pos
    const offsetVector: THREE.Vector3 = (
        new THREE.Vector3().subVectors(newPos, prevPos)
    );

    /*
        velocity = m/s (or 1 unit in both jolt and three)

        assuming we want to represent velocity as m/timeDelta (where timeDelta = seconds per frame),
        we multiply the given velocity by how many timeDeltas are in a second
    */
    return offsetVector.multiplyScalar(1/timeDelta);
}