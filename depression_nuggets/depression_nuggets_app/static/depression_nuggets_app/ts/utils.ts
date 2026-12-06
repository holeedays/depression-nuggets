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

// gets the vertex representation of the three mesh's geometry buffer with scaling and shearing baked in
export function getNormalizedVertices(mesh: THREE.Mesh): THREE.Vector3[] {
    /*
        force the mesh to auto update its world matrix (usually happens every frame in the render loop)
        but we need to make sure we have the most up to date world matrix for our calculations below
    */
    mesh.updateWorldMatrix(true, false);
    
    /*
        create a matrix representing the world scalar component of the mesh in a transform matrix
        this also includes shearing (if the parent is non uniformly scaled and the mesh is rotated)

        since the the position and rotation are initialized during the body creation settings 
        (which is done after the shape is created [see the .createBodyFromShape() fn below] ), we only need to 
        extract the scale of the mesh and apply it to the vertex
    */
    const worldPos: THREE.Vector3 = new THREE.Vector3();
    const worldRot: THREE.Quaternion = new THREE.Quaternion();
    mesh.getWorldPosition(worldPos);
    mesh.getWorldQuaternion(worldRot);

    // create our scale and shear matrix
    const scaleAndShearMatrix: THREE.Matrix4 = (
        new THREE.Matrix4()
        // a scale of (1, 1, 1) signifies no scaling
        .compose(worldPos, worldRot, new THREE.Vector3(1, 1, 1))
        .invert()
        .multiply(mesh.matrixWorld)
    );


    // retrieve the vertex positions buffer/array from the mesh
    const positionAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute = (
        mesh.geometry.getAttribute("position")
    );

    // create temp vectors (of both jolt and three datatypes) to hold the vertex positions 
    const vertex: THREE.Vector3 = new THREE.Vector3();

    // create an array to hold the vertices 
    const normalizedVertices: THREE.Vector3[] = [];
    // iterate through the buffer
    for (let i = 0; i < positionAttr.count; i++) {
        // retrieve the vertex pos from the given index of the bugger
        vertex.fromBufferAttribute(positionAttr, i);
        /*  
            apply the transform matrix onto the vertex to represent the vertex in world space
            (geometry buffers hold only untransformed vertices, the world matrix is separate and is
            applied to the untransformed vertices)

            since world pos and rot will be set during the creation of the jolt body, we'll 
            simply apply the matrix representing the scalar component of the mesh
        */
        vertex.applyMatrix4(scaleAndShearMatrix);

        normalizedVertices.push(vertex.clone());
    }

    return normalizedVertices;
}