import * as THREE from "three";

import { getNormalizedVertices } from "./utils.ts";

// Jolt is the root namespace
import initJolt from "jolt-physics";
import JOLT = initJolt;

// exclamation mark signals to the compiler this value will be initialized before it is accessed
export let Jolt!: typeof initJolt;

// NOTES FOR MESSING WITH QUATERNIONS

//if you want to find the delta between two quaternions you multiply by the inverse
//quaternion error = quaternion.current * Quaternion.Inverse(target);
//when multiplying quaternions in world space it's always world first, local last
//so sometimes transform.rotation *= worldRotationError
// transform.rotation = worldRotationError * transform.rotation

// these are used for collision detection for different items
export const LAYER: {
    NON_MOVING: Readonly<number>,
    MOVING: Readonly<number>,
    CAST_QUERIES: Readonly<number>,
    NUM_OBJ_LAYERS: Readonly<number>
} = {
    NON_MOVING: Object.freeze(0),
    MOVING: Object.freeze(1),
    /*
        used specifically for shape/AABox casting (will only be mapped to collide with static objs)
        to prevent tunneling out of bounds with custom physics
    */
    CAST_QUERIES: Object.freeze(2),
    NUM_OBJ_LAYERS: Object.freeze(3)
};

// wrappers to convert jolt vectors/quats to three vectors/quats and vice versa
export function getThreeVec3(joltVec3: JOLT.Vec3 | JOLT.RVec3): THREE.Vector3 {
    return new THREE.Vector3(joltVec3.GetX(), joltVec3.GetY(), joltVec3.GetZ());
}
export function getJoltVec3(threeVec3: THREE.Vector3): JOLT.Vec3 {
    return new Jolt.Vec3(threeVec3.x, threeVec3.y, threeVec3.z);
}
// RVec3's in jolt represent 64 bit ints
export function getJoltRVec3(threeVec3: THREE.Vector3): JOLT.RVec3 {
    return new Jolt.RVec3(threeVec3.x, threeVec3.y, threeVec3.z);
}
export function getThreeQuat(joltQuat: JOLT.Quat): THREE.Quaternion {
    return new THREE.Quaternion(joltQuat.GetX(), joltQuat.GetY(), joltQuat.GetZ(), joltQuat.GetW());
}
export function getJoltQuat(threeQuat: THREE.Quaternion): JOLT.Quat {
    return new Jolt.Quat(threeQuat.x, threeQuat.y, threeQuat.z, threeQuat.w);
}
// makes a copy of a jolt vec3, rvec3, and quat
export function copy(joltTransform: JOLT.Vec3 | JOLT.RVec3 | JOLT.Quat): JOLT.Vec3 | JOLT.RVec3 | JOLT.Quat {
    if (joltTransform instanceof(Jolt.Vec3))
        return new Jolt.Vec3(joltTransform.GetX(), joltTransform.GetY(), joltTransform.GetZ());
    else if (joltTransform instanceof(Jolt.RVec3))
        return new Jolt.RVec3(joltTransform.GetX(), joltTransform.GetY(), joltTransform.GetZ());
    else 
        return new Jolt.Quat(joltTransform.GetX(), joltTransform.GetY(), joltTransform.GetZ(), joltTransform.GetW());
}

// master class that enables the physics
export class Physics {
    private timeDelta: {current: number};

    public jolt: JOLT.JoltInterface | null = null;
    public physicsSystem: JOLT.PhysicsSystem | null = null;
    public bodyInterface: JOLT.BodyInterface | null = null;
    public settings: JOLT.JoltSettings | null = null;

    constructor (timeDelta: {current: number}) {
        this.timeDelta = timeDelta;
    }

    // umbrella fn to setup the jolt physics system
    public async init(): Promise<void> {
        Jolt = await initJolt();
        this.initPhysics();
    }

    // inits the physics controller
    private initPhysics(): void {
        // Initialize Jolt
        this.settings = new Jolt.JoltSettings();
        // Limit the number of worker threads to 3 (for a total of 4 threads working on the simulation). Note that this
        // value will always be clamped against the number of CPUs in the system - 1
        this.settings.mMaxWorkerThreads = 3; 
        const assertFailed: JOLT.AssertFailedHandlerJS = new Jolt.AssertFailedHandlerJS();
        assertFailed.OnAssertFailed = (expression: number, message: number, file: number, line: number) => {
            console.error(
                `Assert failed: (${expression}) ${message} at ${file}:${line}`
            );
        };
        this.settings.mAssertFailedHandler = assertFailed;

        this.initCollisionFiltering(this.settings);
        this.jolt = new Jolt.JoltInterface(this.settings);
        Jolt.destroy(this.settings);
        this.settings = null;
        this.physicsSystem = this.jolt.GetPhysicsSystem();
        this.bodyInterface = this.physicsSystem.GetBodyInterface();

        // misc setups here...

        /*
            we're just changing the penetration distance here (basically how much physics bodies can 
            intersect with one another)

            adjusting the penetration can help with very thin colliders from being buried in other colliders
        */
        const physicsSettings: JOLT.PhysicsSettings = this.physicsSystem.GetPhysicsSettings();
        physicsSettings.mPenetrationSlop = 0.0001;
        this.physicsSystem.SetPhysicsSettings(physicsSettings);
    }

    // basically just determines what can collide with what based on their layer
    private initCollisionFiltering(settings: JOLT.JoltSettings) {
        // Layer that objects can be in, determines which other objects it can collide with
        // Typically you at least want to have 1 layer for moving bodies and 1 layer for static bodies, but you can have more
        // layers if you want. E.g. you could have a layer for high detail collision (which is not used by the physics simulation
        // but only if you do collision testing).
        let objectFilter: JOLT.ObjectLayerPairFilterTable = new Jolt.ObjectLayerPairFilterTable(LAYER.NUM_OBJ_LAYERS);
        objectFilter.EnableCollision(LAYER.NON_MOVING, LAYER.MOVING);
        objectFilter.EnableCollision(LAYER.MOVING, LAYER.MOVING);
        objectFilter.EnableCollision(LAYER.CAST_QUERIES, LAYER.NON_MOVING);

        // Each broadphase layer results in a separate bounding volume tree in the broad phase. You at least want to have
        // a layer for non-moving and moving objects to avoid having to update a tree full of static objects every frame.
        // You can have a 1-on-1 mapping between object layers and broadphase layers (like in this case) but if you have
        // many object layers you'll be creating many broad phase trees, which is not efficient.
        const BP_LAYER_NON_MOVING: JOLT.BroadPhaseLayer = new Jolt.BroadPhaseLayer(0);
        const BP_LAYER_MOVING: JOLT.BroadPhaseLayer = new Jolt.BroadPhaseLayer(1);
        const NUM_BROAD_PHASE_LAYERS: number = 2;
        let bpInterface: JOLT.BroadPhaseLayerInterfaceTable = new Jolt.BroadPhaseLayerInterfaceTable(
            LAYER.NUM_OBJ_LAYERS, NUM_BROAD_PHASE_LAYERS
        );
        bpInterface.MapObjectToBroadPhaseLayer(LAYER.NON_MOVING, BP_LAYER_NON_MOVING);
        bpInterface.MapObjectToBroadPhaseLayer(LAYER.MOVING, BP_LAYER_MOVING); 
        // map cast queries to an existing layer so that it has a mapped index whe setting the mObjectVsBroadPhaseLayerFilter 
        bpInterface.MapObjectToBroadPhaseLayer(LAYER.CAST_QUERIES, BP_LAYER_NON_MOVING);

        settings.mObjectLayerPairFilter = objectFilter;
        settings.mBroadPhaseLayerInterface = bpInterface;
        settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
            settings.mBroadPhaseLayerInterface, 
            NUM_BROAD_PHASE_LAYERS, 
            settings.mObjectLayerPairFilter, 
            LAYER.NUM_OBJ_LAYERS
        );
    }

    // umbrella function to run in the render loop
    public update(onPhysicsUpdateCallback: () => void): void {
        // updates the physics scene
        this.stepPhysicsScene();
        // update the individual children within the scene
        onPhysicsUpdateCallback();
    }

    // updates the jolt physics scene 
    private stepPhysicsScene(): void {
        // When running below 55 Hz, do 2 steps instead of 1
        const numSteps: number = this.timeDelta.current > 1.0 / 55.0 ? 2 : 1;

        if (this.jolt === null)
            return;

        // Step the physics world
        this.jolt.Step(this.timeDelta.current, numSteps);
    }

    // sets a physics body to static, preventing any physics to it (though it still is in the simulation)
    public pausePhysicsBody(body: JOLT.Body): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        this.bodyInterface.SetMotionType(body.GetID(), Jolt.EMotionType_Static, Jolt.EActivation_DontActivate);
    }

    /*
        sets a physics body to dynamic (because kinematic objs can still phase through static/kinematic objs) while setting
        the gravity factor to 0 (only dynamic type phsyics objects have gravity)

        this allows us to modify the object's velocity/force/etc 
    */
    public pausePhysicsBodyPartial(body: JOLT.Body): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();

        // set the motion type
        this.bodyInterface.SetMotionType(bodyID, Jolt.EMotionType_Dynamic, Jolt.EActivation_Activate);
        // remove any gravity
        this.bodyInterface.SetGravityFactor(bodyID, 0);
    }

    // sets the physics body back to dynamic and gravity factor back to normal, allowing normal physics to occur
    public resumePhysicsBody(body: JOLT.Body): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();

        // set the motion type
        this.bodyInterface.SetMotionType(bodyID, Jolt.EMotionType_Dynamic, Jolt.EActivation_Activate);
        // add back any gravity if it was removed previously
        this.bodyInterface.SetGravityFactor(bodyID, 1);
    }

    // removes the physics body from the simulation 
    public removePhysicsBody(body: JOLT.Body): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();
        // remove the body from the simulation
        this.bodyInterface.RemoveBody(bodyID);
    }

    // add physics body to the simulation
    public addPhysicsBody(body: JOLT.Body): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();
        // add the body back to the simulation
        this.bodyInterface.AddBody(bodyID, Jolt.EActivation_Activate);
    }

    /*
        manually updates a physics body but not through physics means (e.g. we are updating the position and rotation
        of the object instead of applying velocity/angular velocity/or force)

        furthermore these overrides body do not activate the physics body, it remains asleep or becomes asleep if it
        hasn't been before
    */
    public overridePhysicsBodyNonPhysics(
        body: JOLT.Body, 
        position: JOLT.RVec3 | null, 
        rotation: JOLT.Quat | null, 
    ): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();
        
        // create an array to hold any RVec3's and Quats we have to garbage collect
        const cleanUpQueue: (JOLT.RVec3 | JOLT.Quat)[] = [];

        // set position and rotation of the body
        if (position !== null) {
            this.bodyInterface.SetPosition(bodyID, position, Jolt.EActivation_DontActivate);
            cleanUpQueue.push(position);
        }
        if (rotation !== null) {
            this.bodyInterface.SetRotation(bodyID, rotation, Jolt.EActivation_DontActivate);
            cleanUpQueue.push(rotation);
        }

        // send any of the vec3's and quats to garbage collection (SetPosition and SetRotation are pass by value so 
        // destroying these structs will not affect anything)
        this.cleanUp(...cleanUpQueue);
    }

    /*
        overrides a physics body by modifying its physics related properties

        this uses the body interface to handle updating the physics body (which is the recommended way to 
        do it because its thread lock safe, can be updated outside of the physics steps, and wakes up the 
        physics body compared to setting it directly on the body [which doesn't any of these things])
    */
    public overridePhysicsBody(
        body: JOLT.Body,
        velocity: JOLT.Vec3 | null,
        angularVelocity: JOLT.Vec3 | null,
        force: JOLT.Vec3 | null,
        narrowPhaseCheck: boolean, 
        preserveGravity: boolean
    ): void {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return;
        }

        // get the body ID
        const bodyID: JOLT.BodyID = body.GetID();

        // create an array to hold any vec3's we have to garbage collect
        const cleanUpQueue: JOLT.Vec3[] = [];

        if (velocity !== null) {

            // create a var to hold a copy of the velocity vector
            const sampledVelocity: JOLT.Vec3 = copy(velocity) as JOLT.Vec3;
            // if the preserve gravity boolean was set, then we add the current y velocity to the sampled velocity
            if (preserveGravity) {
                const currentBodyVelocity: JOLT.Vec3 = body.GetLinearVelocity();
                sampledVelocity.SetY(sampledVelocity.GetY() + currentBodyVelocity.GetY());
            }

            /*
                if narrowPhaseCheck flag is true, get the non clipping velocity using narrow phase queries 
                
                we use narrow phase queries to allow for sliding velocity (essentially breaking the velocity down
                into its shortened length + some velocity that is tangential [perpendicular] to the surface the obj
                is colliding with); this sliding velocity component is not included when we do broad phase queries)

                if we use broad phase queries, we will not have sliding velocity

                **BIG NOTE: just because we have this check doesn't mean that the object will not clip through another
                object; some meshes (especailly the compound shape ones I presume) are kind of weird and will clip 
                through given a high enough velocity (and low enough frame rate)

            */
            const nonClippingVelocity: JOLT.Vec3 = (
                narrowPhaseCheck ?
                this.getNonClippingVelocityNarrow(body, sampledVelocity) :
                this.getNonClippingVelocityBroad(body, sampledVelocity)
            );
            // set the linear velocity of the body
            this.bodyInterface.SetLinearVelocity(bodyID, nonClippingVelocity);
            // this.bodyInterface.SetLinearVelocity(bodyID, velocity);
            // send the vectors to garbage collections
            cleanUpQueue.push(nonClippingVelocity, velocity, sampledVelocity);
        }

        /*
            NOTE: I've not yet set any ways to get an angular velocity or force without causing clipping
            that will be set up later on if needed
        */
        if (angularVelocity !== null) {
            this.bodyInterface.SetAngularVelocity(bodyID, angularVelocity);
            cleanUpQueue.push(angularVelocity);
        }
        if (force !== null) {
            this.bodyInterface.AddForce(bodyID, force, Jolt.EActivation_Activate);
            cleanUpQueue.push(force);
        }

        // garbage collect the vec3's
        this.cleanUp(...cleanUpQueue);
    }

    /*
        checks how far the body can move before hitting something, then checks the leftover sliding movement again
        (e.g. sliding along one wall could lead into another wall)
        adds the allowed movement from each check into one final velocity

        NOTE: this only returns non clipping velocity in respect to static objs, not dyanmic objs
        this is to allow for fun physics to happen between items that can move while preventing them from suddenly 
        going out of bounds if their velocity is too fast (most likely by phasing through a static obj)
    */
    public getNonClippingVelocityNarrow(
        body: JOLT.Body, 
        currentVelocity: JOLT.Vec3, 
        checkIterations: number = 8
    ): JOLT.Vec3 {
        // if there's no valid frame duration, we can't calculate a distance to cast
        // return a copy because the caller will garbage collect the returned vector
        if (!Number.isFinite(this.timeDelta.current) || this.timeDelta.current <= 0)
            return copy(currentVelocity) as JOLT.Vec3;
        // get the relevant transforms and properties of the jolt body
        const bodyShape: JOLT.Shape = body.GetShape();
        const bodyWorldRot: JOLT.Quat = copy(body.GetRotation()) as JOLT.Quat;
        const bodyWorldPos: JOLT.RVec3 = copy(body.GetCenterOfMassPosition()) as JOLT.RVec3;
        const bodyID: JOLT.BodyID = body.GetID();

        // create a vector3 that holds the sum of all the truncated and sliding velocities throughout the iterations
        const resultantVelocity: JOLT.Vec3 = new Jolt.Vec3(0, 0, 0);
        // holds the remaining movement that we still need to check for collisions
        let targetVelocity: JOLT.Vec3 = copy(currentVelocity) as JOLT.Vec3;

        // run our shape casting simulation by the given number of iterations
        for (let i = 0; i < checkIterations; i++) {
            // split the remaining movement into movement before the hit and sliding movement after it
            const results: {
                truncatedVelocity: JOLT.Vec3, slidingVelocity: JOLT.Vec3, fractionOfInitialVelocity: number 
            } | null = this.getNonClippingVelocityComponentsNarrow(
                bodyShape,
                bodyWorldRot,
                bodyWorldPos,
                bodyID,
                targetVelocity
            );

            // no blocking hit means the remaining movement is clear; add it after the loop
            if (results === null) 
                break;

            // destructure the velocities from the result
            const {truncatedVelocity, slidingVelocity} = results;
            
            // this portion reaches just before the hit, so we can add it to the allowed movement
            resultantVelocity.Set(
                resultantVelocity.GetX() + truncatedVelocity.GetX(),
                resultantVelocity.GetY() + truncatedVelocity.GetY(),
                resultantVelocity.GetZ() + truncatedVelocity.GetZ(),
            );
            // get the truncated velocity in terms of per frame instead of per second
            const truncatedVelocityPerFrame: JOLT.Vec3 = (copy(truncatedVelocity) as JOLT.Vec3).Mul(this.timeDelta.current);
            // move our copied position to where the body would be just before the hit
            // the next cast starts here; this doesn't move the actual physics body yet
            bodyWorldPos.Set(
                bodyWorldPos.GetX() + truncatedVelocityPerFrame.GetX(),
                bodyWorldPos.GetY() + truncatedVelocityPerFrame.GetY(),
                bodyWorldPos.GetZ() + truncatedVelocityPerFrame.GetZ(),
            );

            // send unused objects to garbage collection
            this.cleanUp(truncatedVelocity, truncatedVelocityPerFrame, targetVelocity);

            // check the leftover slide next, since another wall could block that movement too
            targetVelocity = slidingVelocity;

            // if the body isn't moving anymore, just don't waste more memory trying to cast and break the cycle early
            if (targetVelocity.IsNearZero())
                break;

            // if we used every check and still hit something, discard the unchecked leftover movement
            // keep the movement we already confirmed was allowed in resultantVelocity
            if (i === checkIterations - 1)
                targetVelocity.Set(0, 0, 0);
        }

        // finally add the target velocity to the resultant velocity
        resultantVelocity.Set(
            resultantVelocity.GetX() + targetVelocity.GetX(),
            resultantVelocity.GetY() + targetVelocity.GetY(),
            resultantVelocity.GetZ() + targetVelocity.GetZ(),
        );

        // garbage collect any remaining objs
        this.cleanUp(bodyWorldPos, bodyWorldRot, targetVelocity);

        return resultantVelocity;
    }

    /*
        gets the velocity of an object so that it will be just shy of colliding with whatever static obj it might
        hit (see the NOTE below on why this velocity check only checks static objs only)

        also, unlike the getNonClippingVelocityNarrow() fn above, broadphase query does not allow us to compute
        exact geometry collisions, only rough bounding boxes, therefore there is no sliding velocity here

        NOTE: this only returns non clipping velocity in respect to static objs, not dyanmic objs
        this is to allow for fun physics to happen between items that can move while preventing them from suddenly 
        going out of bounds if their velocity is too fast (most likely by phasing through a static obj)
    */
    public getNonClippingVelocityBroad(
        body: JOLT.Body,
        currentVelocity: JOLT.Vec3
    ): JOLT.Vec3 {
        // get the shape, rot, and pos of the body
        const bodyShape: JOLT.Shape = body.GetShape();
        const bodyWorldRot: JOLT.Quat = copy(body.GetRotation()) as JOLT.Quat;
        const bodyWorldPos: JOLT.RVec3 = copy(body.GetPosition()) as JOLT.RVec3;

        // get the results of the AABox casting
        const results: {
            truncatedVelocity: JOLT.Vec3;
            fractionOfInitialVelocity: number
        } | null = this.getNonClippingVelocityComponentsBroad(
            bodyShape,
            bodyWorldRot,
            bodyWorldPos,
            currentVelocity
        );

        // calculate the resultant velocity based on whether there are actual results
        const resultantVelocity: JOLT.Vec3 = (
            results !== null ? 
            results.truncatedVelocity :
            copy(currentVelocity) as JOLT.Vec3
        );

        this.cleanUp(bodyWorldRot, bodyWorldPos);

        return resultantVelocity;
    }

    /*
        casts the shape along this frame's movement and finds the closest hit that blocks it
        returns the velocity before the hit and the leftover velocity that can slide along the surface
        returns null if nothing blocks the movement

        this deals with narrow phase queries meaning it deals with exact collision geometry
    */
    private getNonClippingVelocityComponentsNarrow(
        shape: JOLT.Shape,
        rotation: JOLT.Quat,
        position: JOLT.RVec3,
        ID: JOLT.BodyID,
        currentVelocity: JOLT.Vec3
    ): {
        truncatedVelocity: JOLT.Vec3, slidingVelocity: JOLT.Vec3, fractionOfInitialVelocity: number
    } | null {
        if (this.physicsSystem === null || this.jolt === null) {
            console.warn(
                "Physics system and/or Jolt interface don't exist",
                `Physics System Status: ${this.physicsSystem}`,
                `Jolt Interface Status: ${this.jolt}`
            );
            return null;
        }

        /*
            set a unit vector3 for the scale (we just need to pass this in some other functions, the actual scale 
            is already baked into the shape geometry itself)
        */
        const scale: JOLT.Vec3 = new Jolt.Vec3(1, 1, 1);

        // get the world transform of the shape
        const transform: JOLT.RMat44 = Jolt.RMat44.prototype.sRotationTranslation(
            rotation,
            position
        );

        // multiply velocity by the frame duration to get the distance and direction to cast
        // NOTE: Mul() changes the vector itself, so copy it to keep currentVelocity intact
        const velocityPerFrame: JOLT.Vec3 = (copy(currentVelocity) as JOLT.Vec3).Mul(this.timeDelta.current);

        // create a shape cast
        const shapeCast: JOLT.RShapeCast = new Jolt.RShapeCast(
            shape, 
            scale, 
            transform,
            velocityPerFrame
        );
        // create shape settings
        const shapeCastSettings: JOLT.ShapeCastSettings = new Jolt.ShapeCastSettings();
        // if the shape starts inside another body, calculate the deepest overlap to get a useful penetration axis
        shapeCastSettings.mReturnDeepestPoint = true;
        // cast using the inner shape plus its rounded edge radius
        // this fixed the sideways floor normals we got when the cylinder was barely touching the floor
        shapeCastSettings.mUseShrunkenShapeAndConvexRadius = true;
        // collect all hits so we can skip a floor we're sliding along and still find a wall ahead
        const collector: JOLT.CastShapeAllHitCollisionCollector = new Jolt.CastShapeAllHitCollisionCollector();

        // only check bodies in our non-moving broadphase layer
        const bpLayerFilter: JOLT.DefaultBroadPhaseLayerFilter = new Jolt.DefaultBroadPhaseLayerFilter(
            // look at our filter table
            this.jolt.GetObjectVsBroadPhaseLayerFilter(),
            // retrieve the layer mappings for LAYER.CAST_QUERIES (this should only map to non moving broad phase layers)
            LAYER.CAST_QUERIES
        );
        // do the same thing with the obj layer filter as bp filter
        const objectLayerFilter: JOLT.DefaultObjectLayerFilter = new Jolt.DefaultObjectLayerFilter(
            // look at our filter table
            this.jolt.GetObjectLayerPairFilter(),
            // retrieve the layer mappings for LAYER.CAST_QUERIES (this should only map to non moving object layers)
            LAYER.CAST_QUERIES
        ); 
        /*
            this body filter ignores the given body; in our case, it prevents our shape casting (see below) from
            detecting this given body as a possible collision check
        */
        const bodyFilter: JOLT.IgnoreSingleBodyFilter = new Jolt.IgnoreSingleBodyFilter(ID); 
        // allow all subshapes through this filter
        const shapeFilter: JOLT.ShapeFilter = new Jolt.ShapeFilter(); 

        // use a zero offset so the returned contact points are in world coordinates
        const baseOffset: JOLT.RVec3 = new Jolt.RVec3(0, 0, 0);

        // checks exact collision data; broad phase queries only check bounding box (called aabox) collisions
        const narrowPhaseQuery: JOLT.NarrowPhaseQuery = this.physicsSystem.GetNarrowPhaseQuery();
        // this is what actually does the shape cast to do collision checks
        narrowPhaseQuery.CastShape(
            shapeCast, 
            shapeCastSettings, 
            baseOffset,
            collector,
            bpLayerFilter,
            objectLayerFilter,
            bodyFilter,
            shapeFilter
        );

        // create a var to hold the final velocities and some other metadata
        let finalVelocities: {
            truncatedVelocity: JOLT.Vec3, 
            slidingVelocity: JOLT.Vec3,
            fractionOfInitialVelocity: number
        } | null = null;

        // get all the hits so we can find the closest one we're actually moving into
        const hits: JOLT.ArrayShapeCastResult = collector.get_mHits();
        // these will hold the selected hit and its normalized penetration axis
        let blockingHit: JOLT.ShapeCastResult | null = null;
        const blockingNormal: JOLT.Vec3 = new Jolt.Vec3(0, 0, 0);
        const speed: number = currentVelocity.Length();

        // don't normalize an axis that's basically zero, since we'd be dividing by a nearly zero length
        const minimumAxisLength: number = 1e-12;
        // treat very small inward speeds as zero to avoid blocking movement due to rounding errors
        // e.g. moving along the floor should have a dot product of 0, but we might get a tiny positive number
        // use at least 0.00001 units/second, and increase the tolerance slightly for faster movement
        const approachTolerance: number = Math.max(1e-5, speed * 1e-6);
        // check each hit to see whether it actually blocks the current direction of movement
        for (let i = 0; i < hits.size(); i++) {
            const hit: JOLT.ShapeCastResult = hits.at(i);
            // this vector belongs to the hit, so don't modify or garbage collect it ourselves
            const axis: JOLT.Vec3 = hit.get_mPenetrationAxis();
            const axisLength: number = axis.Length();
            // check if the axis length is large enough to be checked
            if (!Number.isFinite(axisLength) || axisLength < minimumAxisLength)
                continue;

            // normalize the axis so the dot product gives us speed along that direction
            // NOTE: unlike Mul(), Normalized() creates a new vector that we need to garbage collect
            const penetrationDirection: JOLT.Vec3 = axis.Normalized();
            // the axis points in the direction to move the hit body out of the overlap
            // positive dot = moving into it, negative dot = moving away, zero = moving along it
            const approachSpeed: number = currentVelocity.Dot(penetrationDirection);
            // only keep the hit if we're moving into it and it's closer than our previous blocking hit
            if (approachSpeed > approachTolerance && (
                blockingHit === null || hit.get_mFraction() < blockingHit.get_mFraction()
            )) {
                blockingHit = hit;
                blockingNormal.Set(
                    penetrationDirection.GetX(), penetrationDirection.GetY(), penetrationDirection.GetZ()
                );
            }
            // we copied the selected direction into blockingNormal, so this temporary vector is no longer needed
            this.cleanUp(penetrationDirection);
        }

        if (blockingHit !== null) {
            const results: JOLT.ShapeCastResult = blockingHit;
            // leave a small gap before the hit instead of moving exactly onto the contact point
            // this is a distance along the cast direction, not a change to the body's size
            const skinDistance: number = 0.001;
            // get the total distance we wanted to move this frame
            const travelDistance: number = speed * this.timeDelta.current;
            // convert the gap into a fraction of that distance so we can subtract it from mFraction
            const skinFraction: number = skinDistance / travelDistance;
            // get the fraction of initial velocity before collision
            const fractionOfInitialVelocity: number = results.get_mFraction();
            // mFraction tells us how far along the cast the hit happened (e.g. 0.5 means halfway)
            // stop slightly before that point; if we're already overlapping, don't move backward
            const fractionOfVelocity: number = Math.max(
                0, Math.min(1, fractionOfInitialVelocity) - skinFraction
            );

            // multiply by the allowed fraction to get the portion of velocity that reaches just before the hit
            const truncatedVelocity: JOLT.Vec3 = (copy(currentVelocity) as JOLT.Vec3).Mul(fractionOfVelocity);

            // subtract the portion we already used to get the leftover movement after the hit
            // keep this in velocity units; the outer loop multiplies by dt when updating its copied position
            const remainingVelocity: JOLT.Vec3 = (copy(currentVelocity) as JOLT.Vec3).Sub(truncatedVelocity);

            // get how much of the leftover velocity points into the surface
            // clamp negative values to zero so we don't remove movement that's already going away from it
            const normalSpeed: number = Math.max(0, remainingVelocity.Dot(blockingNormal));
            // turn that speed back into a vector pointing into the surface
            const inwardVelocity: JOLT.Vec3 = (copy(blockingNormal) as JOLT.Vec3).Mul(normalSpeed);
            // remove the inward part, leaving only the movement along the surface (our slide)
            // e.g. (3, 0, 4) moving into a wall with axis (1, 0, 0) loses (3, 0, 0), leaving (0, 0, 4)
            const slidingVelocity: JOLT.Vec3 = (copy(remainingVelocity) as JOLT.Vec3).Sub(inwardVelocity);

            // set this to our final velocities obj
            finalVelocities = {
                truncatedVelocity: truncatedVelocity, 
                slidingVelocity: slidingVelocity,
                fractionOfInitialVelocity: fractionOfInitialVelocity
            };

            // clean up the temp objs
            this.cleanUp(remainingVelocity, inwardVelocity);

            // we will not destroy the current velocity vec3, that will be cleaned up in the parent scope
        }

        // clean up all the newly created vars
        this.cleanUp(
            blockingNormal,
            scale,
            transform,
            shapeCast,
            velocityPerFrame,
            shapeCastSettings,
            collector,
            bpLayerFilter,
            objectLayerFilter,
            bodyFilter,
            shapeFilter,
            baseOffset
        );

        return finalVelocities;
    }

    /*
        gets the non clipping velocity of the given object + the fraction of its initial velocity before collision

        since this uses AABox casting (bounding box casting), there is no sliding velocity returned compared to
        the getNonClippingVelocityComponentsNarrow() fn above
    */
    private getNonClippingVelocityComponentsBroad(
        shape: JOLT.Shape,
        rotation: JOLT.Quat,
        position: JOLT.RVec3,
        currentVelocity: JOLT.Vec3
    ): {
        truncatedVelocity: JOLT.Vec3, fractionOfInitialVelocity: number
    } | null {
        if (this.physicsSystem === null || this.jolt === null) {
            console.warn(
                "Physics system and/or Jolt interface don't exist",
                `Physics System Status: ${this.physicsSystem}`,
                `Jolt Interface Status: ${this.jolt}`
            );
            return null;
        }
        
        
        // only check bodies in our non-moving broadphase layer
        const bpLayerFilter: JOLT.DefaultBroadPhaseLayerFilter = new Jolt.DefaultBroadPhaseLayerFilter(
            // look at our filter table
            this.jolt.GetObjectVsBroadPhaseLayerFilter(),
            // retrieve the layer mappings for LAYER.CAST_QUERIES (this should only map to non moving broad phase layers)
            LAYER.CAST_QUERIES
        );
        // do the same thing with the obj layer filter as bp filter
        const objectLayerFilter: JOLT.DefaultObjectLayerFilter = new Jolt.DefaultObjectLayerFilter(
            // look at our filter table
            this.jolt.GetObjectLayerPairFilter(),
            // retrieve the layer mappings for LAYER.CAST_QUERIES (this should only map to non moving object layers)
            LAYER.CAST_QUERIES
        ); 

        // convert the position rvec3 into a vec3
        const positionVec3: JOLT.Vec3 = new Jolt.Vec3(position.GetX(), position.GetY(), position.GetZ());
        // get the matrix of the shape
        const centerOfMass: JOLT.Mat44 = Jolt.Mat44.prototype.sRotationTranslation(rotation, positionVec3);
        // set the scale (should be identity since we're not doing complicated parent logic in jolt)
        const scale: JOLT.Vec3 = new Jolt.Vec3(1, 1, 1);

        // get the bounds of the shape
        const worldSpaceBounds: JOLT.AABox = shape.GetWorldSpaceBounds(centerOfMass, scale);

        // get the velocity per frame
        const velocityPerFrame: JOLT.Vec3 = (copy(currentVelocity) as JOLT.Vec3).Mul(this.timeDelta.current);

        // create an AABox cast and configure its dimensions
        const AABCast: JOLT.AABoxCast = new Jolt.AABoxCast();
        AABCast.mBox = worldSpaceBounds;
        AABCast.mDirection = velocityPerFrame;

        /*
            create 2 vars: 
            one to hold the truncated velocity 
            and another to hold the fraction of initial velocity before collision
        */
        let truncatedVelocity: JOLT.Vec3 = copy(currentVelocity) as JOLT.Vec3;
        let fractionOfInitialVelocity: number = 1;

        // create a collector
        const collector: JOLT.CastShapeBodyCollectorJS = new Jolt.CastShapeBodyCollectorJS();
        // configure the callback for when then the AABox is cast
        collector.AddHit = (resultPtr: number) => {
            // retrieve the results
            const results: JOLT.BroadPhaseCastResult = Jolt.wrapPointer(resultPtr, Jolt.BroadPhaseCastResult);

            // get the fraction
            fractionOfInitialVelocity = results.get_mFraction();

            // create a margin (this is to slightly reduce the fraction returned so the velocity is almost colliding but not yet)
            const margin: number = 1e-5;
            // get the length of the velocity vector
            const velocityLength: number = Math.hypot(
                currentVelocity.GetX(), currentVelocity.GetY(), currentVelocity.GetZ()
            );
            /*
                sometimes the velocity length can be smaller than the margin or 0
                in those cases, if we do margin / velocityLength, we will get either NaN (if length is 0 or
                a really big number)

                the following formula prevents those edge cases from occurring
            */
            const marginFractionOfVelocity: number = velocityLength < margin ? 0 : margin / velocityLength;

            // since AddHit runs multiple times, we need to clean up the instance of truncated velocity
            this.cleanUp(truncatedVelocity);
            // truncated velocity = velocity * fraction - (slight bit off the fraction)
            truncatedVelocity = (
                (copy(currentVelocity) as JOLT.Vec3)
                .Mul(
                    Math.max(0, fractionOfInitialVelocity - marginFractionOfVelocity)
                )
            );

            /*
                the AddHit callback fires multiple times, not including in any particular order hence we 
                want to retain the closest collision possible

                this fn allows us to do so
            */
            collector.UpdateEarlyOutFraction(fractionOfInitialVelocity);
        };

        const broadPhaseQuery: JOLT.BroadPhaseQuery = this.physicsSystem.GetBroadPhaseQuery();
        broadPhaseQuery.CastAABox(
            AABCast,
            collector,
            bpLayerFilter,
            objectLayerFilter
        );

        this.cleanUp(
            bpLayerFilter,
            positionVec3,
            scale,
            velocityPerFrame,
            worldSpaceBounds,
            AABCast,
            objectLayerFilter,
            collector
        );

        return {truncatedVelocity: truncatedVelocity, fractionOfInitialVelocity: fractionOfInitialVelocity};
    }

    // create a physics cube shape
    public createCubePhysicsBody(
        worldPosition: JOLT.RVec3, 
        worldRotation: JOLT.Quat,
        halfExtent: JOLT.Vec3, 
        motionType: JOLT.EMotionType, 
        layer: number,
        mass: number, 
        restitution: number,
        linearDamping: number,
        degreesOfFreedom: JOLT.EAllowedDOFs
    ): JOLT.Body | null {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return null;
        }

        // create the cube shape
        let shape: JOLT.BoxShape = new Jolt.BoxShape(halfExtent, 0.05, undefined);

        // create the body from the shape (clean up of vecs and quats are done in return fn)
        return this.createBodyFromShape(
            shape, 
            worldPosition,
            worldRotation,
            motionType,
            layer,
            mass,
            restitution,
            linearDamping,
            degreesOfFreedom
        );
    }

    // creates a physics sphere shape
    public createSpherePhysicsBody(
        worldPosition: JOLT.RVec3, 
        worldRotation: JOLT.Quat,
        radius: number, 
        motionType: JOLT.EMotionType, 
        layer: number,
        mass: number, 
        restitution: number,
        linearDamping: number,
        degreesOfFreedom: JOLT.EAllowedDOFs
    ): JOLT.Body | null {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return null;
        }

        // create the sphere shape
        let shape: JOLT.SphereShape = new Jolt.SphereShape(radius, undefined);

        // create the body from the shape (clean up of vecs and quats are done in return fn)
        return this.createBodyFromShape(
            shape, 
            worldPosition,
            worldRotation,
            motionType,
            layer,
            mass,
            restitution,
            linearDamping,
            degreesOfFreedom
        );
    }

    // create a cylinder physics shape
    public createCylinderPhysicsBody(
        worldPosition: JOLT.RVec3, 
        worldRotation: JOLT.Quat,
        halfHeight: number,
        radius: number,
        convexRadius: number,
        motionType: JOLT.EMotionType, 
        layer: number,
        mass: number, 
        restitution: number,
        linearDamping: number,
        degreesOfFreedom: JOLT.EAllowedDOFs
    ): JOLT.Body | null {
        if (this.bodyInterface === null) {
            console.warn("Body interface hasn't been initialized");
            return null;
        }

        // create the cylinder shape
        let shape: JOLT.CylinderShape = new Jolt.CylinderShape(
            halfHeight, radius, convexRadius, undefined
        );

        // create the body from the shape (clean up of vecs and quats are done in return fn)
        return this.createBodyFromShape(
            shape, 
            worldPosition,
            worldRotation,
            motionType, 
            layer,
            mass, 
            restitution, 
            linearDamping,
            degreesOfFreedom
        );
    }

    // creates a three mesh for a given shape
    public createMeshForShape(shape: JOLT.Shape): THREE.BufferGeometry {
        // Get triangle data
        let scale: JOLT.Vec3 = new Jolt.Vec3(1, 1, 1);
        let triContext: JOLT.ShapeGetTriangles = new Jolt.ShapeGetTriangles(
            shape, 
            Jolt.AABox.prototype.sBiggest(), 
            shape.GetCenterOfMass(), 
            Jolt.Quat.prototype.sIdentity(), 
            scale
        );
        // remember garbage collection is not automatically done with jolt, you have to manually destroy reference types
        this.cleanUp(scale);

        // Get a view on the triangle data (does not make a copy)
        let vertices: Float32Array = new Float32Array(
            Jolt.HEAPF32.buffer, 
            triContext.GetVerticesData(), 
            triContext.GetVerticesSize() / Float32Array.BYTES_PER_ELEMENT
        );

        // Now move the triangle data to a buffer and clone it so that we can free the memory from the C++ heap (which could be limited in size)
        let buffer: THREE.BufferAttribute = new THREE.BufferAttribute(vertices, 3).clone();
        this.cleanUp(triContext);

        // Create a three mesh
        let geometry: THREE.BufferGeometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', buffer);
        geometry.computeVertexNormals();

        return geometry;
    }

    // creates a jolt shape from the given three mesh
    public createShapeForMesh(
        mesh: THREE.Mesh
    ): JOLT.Shape | null {
        // create the shape settings
        const shapeSettings: JOLT.ShapeSettings = this.getShapeSettingsFromMesh(mesh);
        // get the results from the shape
        const shapeResult: JOLT.ShapeResult = shapeSettings.Create();

        // send the shape settings to garbage collection
        this.cleanUp(shapeSettings);

        /*
            sometmes, the vertices cannot be converted into a valid shape; in those cases,
            just return null
        */
        if (!shapeResult.IsValid()) {
            console.warn("Could not create a valid shape from the vertices of the given mesh: ", mesh);
            return null;
        }

        // return the actual shape from the results
        return shapeResult.Get();
    }

    /*
        creates a shape from any given three obj

        this is a generic fn compared to createShapeForMesh() and will build a compound shape vs a standard
        convex hull shape
    */
    public createShapeForObject(obj: THREE.Object3D): JOLT.Shape | null {
        // since a group contains many different meshes, the shape created must be a compound shape
        const shapeSettings: JOLT.StaticCompoundShapeSettings = new Jolt.StaticCompoundShapeSettings();

        // create a temp vec3 and quat to hold world pos and rot of each individual mesh within the group
        const joltVec3: JOLT.Vec3 = new Jolt.Vec3();
        const joltQuat: JOLT.Quat = new Jolt.Quat();

        // make sure all world matrices are updated
        obj.updateWorldMatrix(true, true);

        /*
            extract the pos and rot from the group 
            
            when we add a shape to a compound jolt shape, we need to express the rot and pos of the 
            child mesh in the group's local space hence we have to do the inverse formulas with the world pos
        */
        const groupPos: THREE.Vector3 = obj.getWorldPosition(new THREE.Vector3());
        const groupRot: THREE.Quaternion = obj.getWorldQuaternion(new THREE.Quaternion());

        /*
            get the inverse (world to group) of the pos and rot of the group ONLY 
            
            in our getShapeSettingsForMesh() fn below, we retrieve the vertices with scaling, shearing, and other
            transforms not corresponding to rotation and positioning already baked into its positioning (cause
            jolt doesn't calculate scale), hence we only need to get the inverse of the matrix of the positioning
            and rotation 
        */
        const worldToGroupMatrix: THREE.Matrix4 = (
            new THREE.Matrix4()
            .compose(groupPos, groupRot, new THREE.Vector3(1, 1, 1))
            .invert()
        );

        // also create vars to hold the mesh's local position and rotation
        const meshLocalPos: THREE.Vector3 = new THREE.Vector3();
        const meshLocalRot: THREE.Quaternion = new THREE.Quaternion();

        // now traverse the group
        obj.traverse((child: THREE.Object3D) => {
            // only create shapes for meshes as they are the only things that actually contain geometry
            if (!(child instanceof THREE.Mesh))
                return;

            // get the local position
            child.getWorldPosition(meshLocalPos).applyMatrix4(worldToGroupMatrix);
            // get the local rotation (we can do this because translation is independent of rotations)
            child.getWorldQuaternion(meshLocalRot)
                .premultiply(groupRot.clone().invert());

            // set the values to the jolt vec3 and quat 
            joltVec3.Set(meshLocalPos.x, meshLocalPos.y, meshLocalPos.z);
            joltQuat.Set(meshLocalRot.x, meshLocalRot.y, meshLocalRot.z, meshLocalRot.w);

            // add the shape to the compound shape
            shapeSettings.AddShape(
                joltVec3,
                joltQuat,
                this.getShapeSettingsFromMesh(child),
                0
            );
        });

        // get the results from the shape
        const shapeResult: JOLT.ShapeResult = shapeSettings.Create();

        // send the shape settings and temp jolt vec + quat to garbage collection
        this.cleanUp(shapeSettings, joltVec3, joltQuat);

        /*
            sometmes, the vertices cannot be converted into a valid shape; in those cases,
            just return null
        */
        if (!shapeResult.IsValid()) {
            console.warn("Could not create a valid shape from the vertices of the given group: ", obj);
            return null;
        }

        // return the actual shape from the results
        return shapeResult.Get();
    }

    // gets the shape settings from as three mesh
    public getShapeSettingsFromMesh(mesh: THREE.Mesh): JOLT.ShapeSettings {
        // create a convex hull shape setting (assuming the mesh is not a standard geometric shape)
        const shapeSettings: JOLT.ConvexHullShapeSettings = new Jolt.ConvexHullShapeSettings();

        // get the normalized vertices of the mesh's geometry buffer
        const normalizedVertices: THREE.Vector3[] = getNormalizedVertices(mesh);
        const joltVec: JOLT.Vec3 = new Jolt.Vec3();

        // iterate through the normalized vertices
        normalizedVertices.forEach((vertex: THREE.Vector3) => {
            // convert the vertex to a jolt data type
            joltVec.Set(vertex.x, vertex.y, vertex.z);
            // add that as a point to the shape settings
            shapeSettings.mPoints.push_back(joltVec);
        });

        this.cleanUp(joltVec);

        return shapeSettings;
    }

    // creates a body from the given jolt shape
    public createBodyFromShape(    
        shape: JOLT.Shape,
        worldPosition: JOLT.RVec3,
        worldRotation: JOLT.Quat,
        motionType: JOLT.EMotionType, 
        layer: number,
        mass: number, 
        restitution: number,
        linearDamping: number,
        degreesOfFreedom: JOLT.EAllowedDOFs
    ): JOLT.Body | null {
        if (this.bodyInterface === null) {
            console.warn("Body interface doesn't exist");
            return null;
        }

        // create a body creation settings with the given params
        let creationSettings: JOLT.BodyCreationSettings = new Jolt.BodyCreationSettings(
            shape, worldPosition, worldRotation, motionType, layer
        );

        // modify the misc physics related params as well 
        creationSettings.mMassPropertiesOverride.mMass = mass;
        creationSettings.mRestitution = restitution;
        creationSettings.mLinearDamping = linearDamping;
        creationSettings.mAllowedDOFs = degreesOfFreedom;

        // create the body
        let body: JOLT.Body = this.bodyInterface.CreateBody(creationSettings);

        // clean up any temp variables used
        this.cleanUp(worldPosition, worldRotation, creationSettings);

        return body;
    }

    // sets up items for garbage collection
    public cleanUp(...joltObjs: any[]): void {
        joltObjs.forEach((joltObj: any) => {
            // clean up for a jolt body is slightly different than a standard obj
            if (joltObj instanceof(Jolt.Body)) {

                if (this.bodyInterface === null)
                    return;

                // we have to use the body interface to remove and destroy the body
                this.bodyInterface.RemoveBody(joltObj.GetID());
                this.bodyInterface.DestroyBody(joltObj.GetID());
            }
            else {
                // in the case of other objects, we can just call jolt.destroy() to remove them from the heap
                Jolt.destroy(joltObj);
            }
        });
    }
}
