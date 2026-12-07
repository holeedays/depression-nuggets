import * as THREE from "three";
import { MovementControllerBase } from "./movement_controller_base.ts";
import { clamp } from "./utils.ts";
import type { ThreeToJolt } from "./threeToJolt.ts";
import type { MKDolly } from "./mk_controller.ts";

export class MKMovementController extends MovementControllerBase {
    private renderer: THREE.WebGLRenderer;

    private mouseDelta: THREE.Vector2 = new THREE.Vector2();
    private totalMouseDelta: THREE.Vector2 = new THREE.Vector2();
    private moveKeysPressed: Set<string> = new Set();
    private sprintKeySet: Set<string> = new Set();
    private keysVectorMap: Record<string,THREE.Vector2> = {};

    constructor(
        movementObject: MKDolly,
        threeToJolt: ThreeToJolt,
        timeDelta: {current: number},
        renderer: THREE.WebGLRenderer,
                
        verticalSens: number,
        horizontalSens: number,
        moveSpeed: number,
        sprintSpeed: number
    ) {
        // init the base class/interface
        super(
            movementObject, 
            threeToJolt, 
            timeDelta, 
            verticalSens, 
            horizontalSens, 
            moveSpeed, 
            sprintSpeed
        );

        // set the other references
        this.renderer = renderer;
    }

    // initialize the movement controller 
    public init(): void {
        // initialize the rotation controls
        this.initRotationControls();
        // initialize the movement controls with a standard set of keys
        this.initMovementControls(
            {
                // use keycodes instead of key strings as using shift+key can cause desyncing issues with the way we're recording key
                // presses (e.g. shift+a results in shift A but if we release shift and then a, the keyup event will only remove shift and a,
                // not capital A)
                UP: ["ArrowUp", "KeyW"],
                DOWN: ["ArrowDown", "KeyS"],
                LEFT: ["ArrowLeft", "KeyA"],
                RIGHT: ["ArrowRight", "KeyD"],
                SPRINT: ["ShiftLeft"]
            }
        );
    }

    // initializes the rotation logic 
    protected initRotationControls(): void {
        // get the canvas element from the renderer
        const canvas: HTMLCanvasElement = this.renderer.domElement;

        // sets pointer lock on the canvas so our mouse move is unbounded by the screen space
        // also to escape from a pointer lock, just press escape like usual
        canvas.addEventListener("click", async (ev: MouseEvent) => {
            try {
                await canvas.requestPointerLock();
            } 
            catch (err) {
                console.warn("Could not request pointer lock", err);
            }
        });

        // set the actual mousemove logic
        // NOTE: document has the pointer lock element property but window doesn't
        document.addEventListener("mousemove", (ev: MouseEvent) => {
            // check that the current pointer lock element is canvas 
            if (document.pointerLockElement === canvas) {
                // movementY and movementX return the mouse delta between the past position and the current one
                // pretty neat
                // add that value to the current mouse delta (mouse delta represents the total delta of the mouse
                // in one rendering frame, updateRotation() will reset the mouse delta after every frame)
                this.mouseDelta.y += ev.movementY;
                this.mouseDelta.x += ev.movementX;
            }
        });
    }

    // setups the event listeners and fields needed to control positional movement
    protected initMovementControls(
        keys: {
            UP: string[],
            DOWN: string[],
            LEFT: string[],
            RIGHT: string[],
            SPRINT: string[]
        }
    ): void {
        // create a tuple of the directional keys
        const directionalKeysTuple: [string[], string[], string[], string[]] = [
            keys.UP, keys.DOWN, keys.LEFT, keys.RIGHT
        ];
        // create a corresponding tuple of directional vectors
        const directionalVectors: [THREE.Vector2, THREE.Vector2, THREE.Vector2, THREE.Vector2] = [
            new THREE.Vector2(0, -1),
            new THREE.Vector2(0, 1),
            new THREE.Vector2(-1, 0),
            new THREE.Vector2(1, 0),
        ]
        // iterate through the key tuple
        directionalKeysTuple.forEach((keyNamesArray: string[], i: number) => {
            // get the directional vector
            const directionalVector: THREE.Vector2 | undefined = directionalVectors[i];
            // this shouldn't return undefined, but I have to put this here to satisfy the compiler
            if (directionalVector === undefined)
                return;

            // loop through the key names in each key name array
            keyNamesArray.forEach((keyName: string) => {
                // map the key name to a directional vector
                this.keysVectorMap[keyName] = directionalVector;
            });
        });

        // create a key set of the sprint key (to be used later) and assign it to the global var sprintKeySet
        this.sprintKeySet = new Set(keys.SPRINT);
        // the logic here is simple: produce a set that includes all the keys currently held down
        // in the update loop, check which keys are held down and creating a resultant vector from it
        // sadly we had to do this because keydown only accepts one keypress at a time (e.g. if you press
        // a and d, it will return a once and then multiple logs of d or vice versa) 
        window.addEventListener("keydown", (ev: KeyboardEvent) => this.moveKeysPressed.add(ev.code));
        window.addEventListener("keyup", (ev: KeyboardEvent) => this.moveKeysPressed.delete(ev.code));
    }

    // this runs in the render animation loop
    public update(): void {
        // rotate the object  
        this.updateRotation();
        // update the movement
        this.updatePosition();
    }

    // updates the rotation/orientation 
    protected updateRotation(): void {
        if (this.movementObject.body === null) {
            console.warn("The movement object body hasn't been initialized");
            return;
        }

        // update the delta based on the mouse delta

        /*
            make sure to clamp the value for the y delta (rotation around the x axis in euler coords) to prevent disorienting the user
            
            since we added a camStartingRotDeg property to the movement controller base class (which determines the 
            starting point of the rotation, we have to subtract the standard [-90,90] rotation range on the x axis from
            the cam's starting rot along the x axis)
        */
        this.totalMouseDelta.y = clamp(
            this.totalMouseDelta.y - this.mouseDelta.y * this.verticalSens * this.timeDelta.current,
            -90 - this.camStartingRotDeg.x,
            90 - this.camStartingRotDeg.x
        );
        this.totalMouseDelta.x -= this.mouseDelta.x * this.horizontalSens * this.timeDelta.current;

        /*
            get the euler representation of the rotations
            NOTE: they are in radians so we have to convert the values here

            equations are: initialStartingRot + mouseDelta converted to radians
        */
        const eulerRotY: THREE.Euler = new THREE.Euler(
            0, 
            (this.camStartingRotDeg.y + this.totalMouseDelta.x) * Math.PI/180, // rot around the y axis 
            0
        ); 
        const eulerRotX: THREE.Euler = new THREE.Euler(
            (this.camStartingRotDeg.x + this.totalMouseDelta.y) * Math.PI/180, // rot around the x axis
            0,
            0
        ); 
        // convert them to individual quaternions
        const quatRotY: THREE.Quaternion = new THREE.Quaternion().setFromEuler(eulerRotY);
        const quatRotX: THREE.Quaternion = new THREE.Quaternion().setFromEuler(eulerRotX);

        // set the rotation 

        // the movement object's cam will handle the rotation along the x axis
        this.movementObject.cam.setRotationFromQuaternion(quatRotX);
        // the movement object's body will handle the rotation along the y axis
        this.threeToJolt.updateThreeToJoltBody(
            this.movementObject.body, 
            {position: null, rotation: quatRotY},
            null
        );

        // reset mouseDelta's position back to (0,0) 
        this.mouseDelta.x = 0;
        this.mouseDelta.y = 0;
    }

    // updates the movement object's position
    protected updatePosition(): void {
        if (this.movementObject.body === null) {
            console.warn("The movement object body hasn't been initialized");
            return;
        }

        // create a boolean that flags whether a sprint key is pressed or not
        let sprintKeyPressed: boolean = false;
        // create a vector that holds the sum of all the vectors pressed
        const netMovementVector: THREE.Vector2 = new THREE.Vector2;
        // iterate through the set of keys pressed
        this.moveKeysPressed.values().forEach((keyName: string) => {
            // check if the sprint key is pressed
            if (this.sprintKeySet.has(keyName)) {
                // if so, set the sprintKeyPressed bool flag to true
                sprintKeyPressed = true;
                // move onto the next loop
                return;
            }

            // check if there is a corresponding vector to the given key
            const directionalVector: THREE.Vector2 | undefined = this.keysVectorMap[keyName];
            if (directionalVector === undefined)
                return;
            // if so, add the the vector to the net movement vector
            netMovementVector.add(directionalVector);
        });

        // get the target move speed based on whether the sprint key was pressed or not
        const targetMoveSpeed: number = sprintKeyPressed ? this.sprintSpeed : this.moveSpeed;
        // convert the net movement vector into a vector3 so we can apply rotations and use it to update
        // the object's position
        const netMovementVector3: THREE.Vector3 = new THREE.Vector3(
            netMovementVector.x * targetMoveSpeed * this.timeDelta.current, 
            0, 
            netMovementVector.y * targetMoveSpeed * this.timeDelta.current
        )
        // extract the rotation from the body
        const bodyRot: THREE.Quaternion = new THREE.Quaternion();
        this.movementObject.body.getWorldQuaternion(bodyRot);

        // apply the net rot to the net movement vector
        netMovementVector3.applyQuaternion(bodyRot);
        /*
            calculate the velocity the object needs to arrive at the new position (which is
            equivalent to its current pos + net movement vector) in the next frame
        */
        const velocity: THREE.Vector3 = (
            netMovementVector3.multiplyScalar(1/this.timeDelta.current)
        )
        // move the object with this velocity
        this.threeToJolt.updateThreeToJoltBody(
            this.movementObject.body,
            null,
            {
                velocity: velocity, 
                /*
                    also prevent any unwanted rotation from collisions (degree of freedom is restricted to y axis
                    but that still implicates that the player obj can rotate uncontrollably on the y axis when hit)
                */
                angularVelocity: new THREE.Vector3(0, 0, 0), 
                force: null, 
                narrowPhaseCheck: true, 
                preserveGravity: true
            }
        );
    }
}