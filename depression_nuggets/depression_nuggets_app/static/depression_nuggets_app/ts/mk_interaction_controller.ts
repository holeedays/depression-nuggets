import * as THREE from "three";
import { InteractionControllerBase, type ActiveInteraction } from "./interaction_controller_base.ts";
import { ThreeToJolt } from "./threeToJolt.ts";
import { getVelocity } from "./utils.ts";
import { type MKDolly } from "./mk_controller.ts";

export class MKInteractionController extends InteractionControllerBase {
    private interactionOrigin: MKDolly;
    private activeInteraction: ActiveInteraction | null = null;
    private interactionControlToggled: boolean = false;

    private djangoConfig: HTMLDivElement | null;

    private crosshairSize: THREE.Vector3;
    private crosshairDist: number;
    public crosshair: THREE.Sprite | null = null;

    constructor(
        interactionOrigin: MKDolly, 
        threeToJolt: ThreeToJolt,
        interactableObjs: THREE.Object3D[],
        timeDelta: {current: number},
        djangoConfig: HTMLDivElement | null,

        raycastNear: number,
        raycastFar: number,
        crosshairSize: THREE.Vector3,
        crosshairDist: number
    ) {
        // init the base class/interface
        super(threeToJolt, interactableObjs, timeDelta, raycastNear, raycastFar);

        // init other references
        this.interactionOrigin = interactionOrigin;
        this.djangoConfig = djangoConfig;

        // init the additional params
        this.crosshairSize = crosshairSize;
        this.crosshairDist = crosshairDist;
    }

    // inits the interaction controller
    public init(): void {
        // init interaction controls
        this.initInteractionControls(["E", "e"], true);
        // inits the crosshair
        this.initCrosshair();
    }

    // initializes interaction controls
    protected initInteractionControls(
        interactionKeys: string[] | null,
        useMouse: boolean
    ): void {

        // if an array of interaction keys has been passed
        if (interactionKeys !== null) {
            // add key press event listener logic 

            // have a set to hold all the available interaction keys
            const interactionKeySet: Set<string> = new Set(interactionKeys);

            // handle keyup logic here... we want key up because we don't want to allow holding down a key constantly to count as
            // a valid key press (would function kind of funkily)
            window.addEventListener("keyup", (ev: KeyboardEvent) => {
                // if the key pressed is included in the set
                if (interactionKeySet.has(ev.key)) {
                    // set the interaction control toggled to true
                    this.interactionControlToggled = true;
                }
            });
        }

        // if use mouse is enabled
        if (useMouse) {
            // handle mouse down logic here
            window.addEventListener("click", (ev: MouseEvent) => {
                this.interactionControlToggled = true;
            });
        }
    }

    // creates a crosshair sprite and stores the instance
    private initCrosshair(): void {
        if (this.djangoConfig === null) {
            console.warn("Django config doesn't exist");
            return;
        }

        // get the static assets path from the django config
        const staticPath: string | undefined = this.djangoConfig.dataset.staticPath;
        if (staticPath === undefined) {
            console.warn("Static path attribute has not been configured on the django config");
            return;
        }

        // load the image as a texture
        const map: THREE.Texture = new THREE.TextureLoader().load(staticPath + "depression_nuggets_app/decals/crosshair.png");
        // set it to a sprite material
        const material: THREE.SpriteMaterial = new THREE.SpriteMaterial({ map: map });
        // set the newly created sprite to the crosshair variable
        this.crosshair = new THREE.Sprite(material);

        // change the scale of the sprite
        this.crosshair.scale.copy(this.crosshairSize);

        // was originally going to child the sprite to the interaction obj but I'd figure I'll do it later if more complex setups
        // are required, we will stick with manually updating position for now and will add the sprite hair in the three_canvas instance
    }

    // updates the interaction handling
    // put this in the render loop
    public update(): void {
        // update raycasting
        const raycastResults: THREE.Intersection[] = this.updateRaycasts();
        // update the interaction logic based on the raycast results
        this.updateInteractionLogic(raycastResults);
        // update the active interactions (if there are any)
        this.updateActiveInteraction();
        // and update the crosshair
        this.updateCrosshair(raycastResults);
    }

    // handles raycasting in the update loop and returns the results
    protected updateRaycasts(): THREE.Intersection[] {
        /*
            get the forward vector of the interaction origin's camera

            since getWorldDirection() is (0, 0, 1) instead of (0, 0, -1) [(0, 0, -1) is the dir the camera
            faces which doesn't make a whole lot of sense when every other object's forward is the opposite z value]
            and the interaction origin object we pass might not be the camera itself, we have to set the forward by applying
            the rot of the interaction origin to a vector3 of (0, 0, -1)
        */
        const currentOriginCamWorldRot: THREE.Quaternion = new THREE.Quaternion();
        this.interactionOrigin.cam.getWorldQuaternion(currentOriginCamWorldRot);

        const currentOriginCamForward: THREE.Vector3 = new THREE.Vector3(0, 0, -1).applyQuaternion(currentOriginCamWorldRot);

        // get the world pos of the origin's cam
        const currentOriginCamWorldPos: THREE.Vector3 = new THREE.Vector3();
        this.interactionOrigin.cam.getWorldPosition(currentOriginCamWorldPos);    

        // create a new raycaster
        const raycaster: THREE.Raycaster = new THREE.Raycaster(
            currentOriginCamWorldPos,
            currentOriginCamForward,
            this.raycastNear,
            this.raycastFar
        );

        // return the objects the raycaster has intersected with 
        return raycaster.intersectObjects(this.interactableSceneObjs);
    }

    // handles interaction logic with the given raycasted results
    protected updateInteractionLogic(raycastResults: THREE.Intersection[]): void {
        // if a key/mouse pressed was toggled in this frame and we are not currently holding anything and the raycast actually hit something
        if (
            this.interactionControlToggled && 
            this.activeInteraction === null &&
            raycastResults.length > 0
        ) {
            // get the closest intersection object (raycaster.intersectObjects() always returns intersections based on ascending distance
            // [so closest --> farthest])

            // we don't technically need the undefined check but the typescript compiler needs to be certain an indexed value
            // actually exists
            const closestRaycastedIntersection: THREE.Intersection | undefined = raycastResults[0];
            if (closestRaycastedIntersection === undefined)
                return;

            // extract some metadata from the raycasted obj

            /*
                raycasting actually checks objects recursively for any raycast hits
                
                because of that, the actual raycasted obj that we hit maybe the child of one the objs in
                our interactable scene objs array (given that the element is actually a group instead of an 
                actual mesh, which is what raycasting actually hits)

                we need the actual obj in the array, not the child, so we have to recursively find the parent
                that is included the interactable scene objs array
            */
            let targetObj: THREE.Object3D = closestRaycastedIntersection.object;
            /*
                sometimes the scene objs array may be updated
                
                to account for this, we'll create a new set of the most up to date scene objs 
                (union would work if we had an existing set but it's okay, this works more or less the same)
            */
            const interactableSceneObjsSet: Set<THREE.Object3D> = new Set(this.interactableSceneObjs);
            while (!interactableSceneObjsSet.has(targetObj)) {

                if (targetObj.parent === null) {
                    console.warn("This object doesn't have a parent: ", targetObj);
                    return;
                }   

                targetObj = targetObj.parent;
            }

            // get the world matrix of the target obj
            const targetObjWorldMatrix: THREE.Matrix4 = targetObj.matrixWorld.clone();
            // get the world matrix of the interaction origin's camera 
            const originWorldMatrix: THREE.Matrix4 = this.interactionOrigin.cam.matrixWorld.clone();
            // get the local matrix of the target obj from the given origin and raycasted obj world matrices
            const initialLocalMatrix: THREE.Matrix4 = originWorldMatrix.invert().multiply(targetObjWorldMatrix);

            // also extract the world position from the target obj
            const targetObjWorldPos: THREE.Vector3 = new THREE.Vector3();
            targetObj.getWorldPosition(targetObjWorldPos);

            this.activeInteraction = {
                obj: targetObj, 
                /*
                    since both matrices are in world space and we need the raycasted world matrix to be represented 
                    in local space (of the interaction origin) we multiply the inverse of the interaction origin matrix 
                    by the raycasted object matrix

                    think of multiplying by the inverse as getting the offset between the origin matrix and the 
                    raycasted object matrix (e.g. the 'net matrix;, which is the local matrix of the raycasted obj)
                */
                initialLocalMatrix: initialLocalMatrix,
                /*
                    create an array containing the raycasted object's current position and any subsequent positions 
                    it assumes

                    it's not exactly all of them, just positions whose offset vectors are going in the same direction; 
                    in the case that there are positions representing opposite directions, the old recorded positions 
                    would be cleared
                */
                previousWorldPositions: [targetObjWorldPos],
                // we're not using current hold dist right now so we'll keep the value null
                currentHoldDist: null
            };

            // also handle the physics here
            // essentially just pause the physics for the physics obj associated with this raycasted obj
            this.threeToJolt.pausePhysicsForThreeObj(targetObj, true);
        }
        // if key was pressed and we are holding something
        else if (
            this.interactionControlToggled &&
            this.activeInteraction !== null
        ) {
            // destructure the needed properties
            const {obj, previousWorldPositions} = this.activeInteraction;

            // get the velocity the obj is supposed to be at when it is released
            const throwVelocity: THREE.Vector3 = this.getThrowVelocity(obj, previousWorldPositions, 3);

            // apply the new velocity to the interacted obj
            this.threeToJolt.updateThreeToJoltBody(
                obj,
                null,
                {
                    velocity: throwVelocity, 
                    angularVelocity: null, 
                    force: null, 
                    // for the velocity check, we will use a broad phase query check instead of a narrow phase one
                    narrowPhaseCheck: false, 
                    preserveGravity: false
                }
            );
            // resume the physics body associated with this obj
            this.threeToJolt.resumePhysicsForThreeObj(obj);

            // set the active interaction var to null (essentially dropping the object)
            this.activeInteraction = null;
        }

        // in every update frame, always toggle off the interaction control toggle
        this.interactionControlToggled = false;
    }

    // updates the active interaction obj (if there is any)
    protected updateActiveInteraction(): void {
        if (this.activeInteraction === null)
            return;

        // destructure the needed properties from the active interaction obj
        const {obj, initialLocalMatrix, previousWorldPositions} = this.activeInteraction;

        // get the new pos/rot/scale of the active interaction obj
        const newTransforms: {
            newPos: THREE.Vector3, newQuat: THREE.Quaternion, newScale: THREE.Vector3
        } | null = this.getNewTransform(initialLocalMatrix);

        if (newTransforms === null) 
            return;

        // get the velocity the obj should be going to reach the new pos in the next frame

        // create a vector3 to store the interacted obj's current world pos
        const currentInteractedObjWorldPos: THREE.Vector3 = new THREE.Vector3();
        // get the world position
        obj.getWorldPosition(currentInteractedObjWorldPos);
        // now get the velocity to go from the obj's current pos to the new pos, scaled by the current timeDelta
        const velocity: THREE.Vector3 = getVelocity(
            currentInteractedObjWorldPos, 
            newTransforms.newPos, 
            this.timeDelta.current
        );

        // update the world pos array with the world pos of the current interacted obj
        this.updateWorldPosArray(currentInteractedObjWorldPos, previousWorldPositions);

        // finally update the jolt body with the given velocity and the new quaternion
        this.threeToJolt.updateThreeToJoltBody(
            obj,
            {position: null, rotation: newTransforms.newQuat},
            {velocity: velocity, angularVelocity: null, force: null, narrowPhaseCheck: true, preserveGravity: false}
        );
    }

    // get the new transform of the object given its initial local matrix
    protected getNewTransform(initialLocalMatrix: THREE.Matrix4): {
        newPos: THREE.Vector3, newQuat: THREE.Quaternion, newScale: THREE.Vector3
    } | null {
        // get the world matrix of the interaction origin's camera
        const originWorldMatrix: THREE.Matrix4 = this.interactionOrigin.cam.matrixWorld.clone();
        // the resultant matrix is = current interaction origin transform matrix x local transformation matrix during time of pickup
        // (read right to left)
        const resultantMatrix: THREE.Matrix4 = originWorldMatrix.multiply(initialLocalMatrix);
        
        // create vars to hold the new pos, quat, and scale resulting from the resultant matrix
        const newPos: THREE.Vector3 = new THREE.Vector3();
        const newQuat: THREE.Quaternion = new THREE.Quaternion();
        const newScale: THREE.Vector3 = new THREE.Vector3();

        // decomposing the matrix separates the matrix into its different components, we can then just handle each component separately (this is
        // more convenient than setting the matrix explicitly)
        resultantMatrix.decompose(
            newPos,
            newQuat,
            newScale
        );

        return {newPos: newPos, newQuat: newQuat, newScale};
    }

    // updates the styling and positioning of the crosshair sprite
    private updateCrosshair(raycastResults: THREE.Intersection[]): void {
        if (this.crosshair === null) {
            console.warn("Crosshair sprite hasn't been initialized");
            return;
        }

        // update the styling of the crosshair here ...
        if (raycastResults.length > 0 && this.activeInteraction === null) 
            this.crosshair.material.opacity = 0.7;
        else 
            this.crosshair.material.opacity = 1;

        // update the positioning of the crosshair here...

        /*
            get the quaternion rotation of the interaction origin (extract it from the camera, since it is the child of
            the body so it's rotation contains both the body's rotation and itself)
        */
        const originCamWorldRot: THREE.Quaternion = new THREE.Quaternion();
        this.interactionOrigin.cam.getWorldQuaternion(originCamWorldRot);
        // apply the rotation to the forward vector (technically this is the opposite direction of forward for all objects, however, this
        // faces the direction of where the camera faces so we'll keep it like this for consistency)
        const originForward: THREE.Vector3 = new THREE.Vector3(0, 0, -1).applyQuaternion(originCamWorldRot);
        // get the world position of the interaction origin (again use the camera since the crosshair is respective
        // to the camera)
        const originBodyWorldPos: THREE.Vector3 = new THREE.Vector3();
        this.interactionOrigin.cam.getWorldPosition(originBodyWorldPos);

        // set the position as the origin's position + the origin forward * crosshair dist
        this.crosshair.position.copy(
            originBodyWorldPos.add(
                originForward.multiplyScalar(this.crosshairDist)
            )
        );
    }
}