import * as THREE from "three";
import { ThreeToJolt } from "./threeToJolt.ts";
import { getVelocity } from "./utils.ts";
import { max } from "three/tsl";

// this represents the metadata surrounding an actively interacted obj
export interface ActiveInteraction {
    intersection: THREE.Intersection, 
    initialLocalMatrix: THREE.Matrix4,
    previousWorldPositions: THREE.Vector3[],
    currentHoldDist: number | null
}

// serves as an interface implementation for interaction controller classes
export abstract class InteractionControllerBase {
    protected threeToJolt: ThreeToJolt;
    protected interactableSceneObjs: THREE.Object3D[];
    protected timeDelta: {current: number};

    protected raycastNear: number;
    protected raycastFar: number;

    constructor(
        threeToJolt: ThreeToJolt,
        sceneObjs: THREE.Object3D[],
        timeDelta: {current: number},

        raycastNear: number = 0,
        raycastFar: number = Number.POSITIVE_INFINITY,
    ) {
        // references
        this.threeToJolt = threeToJolt;
        this.interactableSceneObjs = sceneObjs;
        this.timeDelta = timeDelta;

        // params
        this.raycastNear = raycastNear;
        this.raycastFar = raycastFar;
    }

    /*
        abstract classes don't allow private as the private access modifier would prevent subclasses from 
        interacting with it; only protected (private for all classes that extend/related to this) and public are allowed
        
        make sure to match the signatures with this interface class and the child classes that extend from this
    */

    // init methods

    public abstract init(): void;
    // ...args: any[] flag allows child classes to put in any params for this fn
    protected abstract initInteractionControls(...args: any[]): void;

    // update methods

    public abstract update(...args: any[]): void;
    protected abstract updateRaycasts(): THREE.Intersection[] | [THREE.Intersection[], THREE.Intersection[]];
    protected abstract updateInteractionLogic(
        raycastResults: THREE.Intersection[] | [THREE.Intersection[], THREE.Intersection[]]
    ): void;
    protected abstract updateActiveInteraction(...args: any[]): void;
    protected abstract getNewTransform(...args: any[]): {
        newPos: THREE.Vector3, newQuat: THREE.Quaternion, newScale: THREE.Vector3
    } | null;
    /*
        updates the world pos array of the given active interaction obj based on the new position the 
        interacted obj is supposed to move to

        think of this as a fancy append fn for the array
    */
    protected updateWorldPosArray(
        newPos: THREE.Vector3,
        previousWorldPositions: THREE.Vector3[]
    ): void {
        // get the array length
        const arrayLength: number = previousWorldPositions.length;

        // if there are more than 1 position recorded 
        if (arrayLength > 1) {
            // get the last frame world position
            const lastFrameWorldPos: THREE.Vector3 = (
                previousWorldPositions[arrayLength - 1] ?? new THREE.Vector3()
            );
            // get the frame before that frame's world position as well
            const lastLastFrameWorldPos: THREE.Vector3 = (
                previousWorldPositions[arrayLength - 2] ?? new THREE.Vector3()
            );
            // get the normalized directional vector from the last last frame to the last frame world pos
            const prevFrameDirVectorNormalized: THREE.Vector3 = (
                new THREE.Vector3()
                .subVectors(lastFrameWorldPos, lastLastFrameWorldPos)
                .normalize()
            );
            // get the normalized directional vectore from the last frame's world pos to the new pos as well
            const currentFrameDirVectorNormalized: THREE.Vector3 = (
                new THREE.Vector3()
                .subVectors(newPos, lastFrameWorldPos)
                .normalize()
            );

            /*
                get the dot product of the directional vectors (to tell us if they are going in the same direction
                or not)

                since we've normalized the vectors, the dot product is in the range [-1, 1]

                -1 means fully opposite directions, 0 means they are perpendicular, 1 means 
                they are facing the exact same direction 
            */
            const dotProduct: number = prevFrameDirVectorNormalized.dot(currentFrameDirVectorNormalized);


            /*
                if the vectors are facing far enough from each other (meaning the interacted object is moving
                in basically not the same general direction it was going before)

                will be using a magic number for the dot product threshold
            */
            if (dotProduct < 0.5) {
                /*
                    since an array is also a reference type, we don't have to worry about changing
                    the previousWorldPositions property on the active interaction obj directly so long as we don't 
                    reassign the array in the property or set the array to a new array []
                */

                // clear the previous entries of the array
                previousWorldPositions.splice(0);
            }
        }

        // push the new position here
        previousWorldPositions.push(newPos);
    }
    /*
        gets the throw velocity of an interacted object (e.g. when the obj is released or dropped)

        it calculates the average velocity of an element based on its previous position max frames ago (or less
        depending on how big the world position array is) and its most recent pos

        generally the more frames, the funkier the throw will be, sweet spot is about 3-4 (or less)
    */
    protected getThrowVelocity(
        interactedObj: THREE.Object3D,
        previousWorldPositions: THREE.Vector3[],
        maxFrames: number
    ): THREE.Vector3 {
        const arrayLength: number = previousWorldPositions.length;
        // clamp the number of frames to either the max frames or the array length if it's too short
        const frames: number = arrayLength >= maxFrames ? maxFrames : arrayLength;

        // get the past world pos based on how many frames away from the most recently recorded world pos
        const pastWorldPos: THREE.Vector3 | undefined = previousWorldPositions[arrayLength - frames];
        if (pastWorldPos === undefined)
            return new THREE.Vector3();

        // get the current world pos
        const currentWorldPos: THREE.Vector3 = new THREE.Vector3();
        interactedObj.getWorldPosition(currentWorldPos);

        // return the velocity 
        return getVelocity(pastWorldPos, currentWorldPos, this.timeDelta.current);
    }
}