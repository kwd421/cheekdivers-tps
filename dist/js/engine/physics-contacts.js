// REEDLINE engine: the contact listener of a PhysicsWorld. It marks a ball
// supported when a contact pushes it up, counts the bodies each ball touches,
// and queues a first-touch impact (world.pendingImpacts) per new contact.
// Dynamic pairs at the same point are rejected (stacked pool balls).
// Optional first surface for a ball. Copy the other body's point during
// contact, before the solver can carry the ball away from the impact.
function surfacePoint(out, owner, manifold, up, points) {
  if (out.record || !owner || !points.size()) return;
  const base = manifold.mBaseOffset, p = points.at(0);
  out.x = base.GetX() + p.GetX(); out.y = base.GetY() + p.GetY(); out.z = base.GetZ() + p.GetZ();
  out.record = owner; out.up = up;
}

export function contactListener(J, world) {
  const listener = new J.ContactListenerJS();
  // A fast ball can already rebound at this separation. A tighter cutoff
  // would miss the first supported step and let it skip an entire bounce.
  const contactSlop = world.sys.GetPhysicsSettings().mSpeculativeContactDistance;
  listener.OnContactValidate = (pB1, pB2) => {
    const b1 = J.wrapPointer(pB1, J.Body);
    const b2 = J.wrapPointer(pB2, J.Body);
    if (b1.IsDynamic() && b2.IsDynamic()) {
      const p1 = b1.GetPosition();
      const x1 = p1.GetX(), y1 = p1.GetY(), z1 = p1.GetZ();
      const p2 = b2.GetPosition();
      const dx = p2.GetX() - x1, dy = p2.GetY() - y1, dz = p2.GetZ() - z1;
      if (dx * dx + dy * dy + dz * dz < 1e-6) return J.ValidateResult_RejectAllContactsForThisBodyPair;
    }
    return J.ValidateResult_AcceptAllContactsForThisBodyPair;
  };
  const updateContact = (pB1, pB2, pManifold, pSettings, started) => {
    const b1 = J.wrapPointer(pB1, J.Body);
    const b2 = J.wrapPointer(pB2, J.Body);
    const contactSettings = J.wrapPointer(pSettings, J.ContactSettings);
    // Use max restitution (scene colliders have 0) and average friction to match throw preview.
    contactSettings.mCombinedRestitution = Math.max(b1.GetRestitution(), b2.GetRestitution());
    contactSettings.mCombinedFriction = (b1.GetFriction() + b2.GetFriction()) * 0.5;

    const id1 = b1.GetID().GetIndexAndSequenceNumber();
    const id2 = b2.GetID().GetIndexAndSequenceNumber();
    const r1 = world.contacts.get(id1);
    const r2 = world.contacts.get(id2);
    if (!r1 && !r2) return;

    const manifold = J.wrapPointer(pManifold, J.ContactManifold);
    const n = manifold.mWorldSpaceNormal, ny = n.GetY();
    if (manifold.mPenetrationDepth >= -contactSlop) {
      if (r1?.surface) surfacePoint(r1.surface, world.rays.owners.get(id2), manifold, -ny, manifold.mRelativeContactPointsOn2);
      if (r2?.surface) surfacePoint(r2.surface, world.rays.owners.get(id1), manifold, ny, manifold.mRelativeContactPointsOn1);
      // Normal points from body 1 to body 2: flip sign when checking body 1 support.
      const r = ny < -.5 ? r1 : ny > .5 ? r2 : null;
      if (r?.enabled && (!r.supported || r.supportNormal.y < Math.abs(ny))) {
        const up = Math.sign(ny);
        r.supportNormal.x = up * n.GetX(); r.supportNormal.y = up * ny; r.supportNormal.z = up * n.GetZ();
        r.supported = true;
      }
    }
    if (started) {
      if (r1?.enabled) {
        const prev = r1.touching.get(id2) || 0;
        r1.touching.set(id2, prev + 1);
        if (prev === 0) world.pendingImpacts.push(id1);
      }
      if (r2?.enabled) {
        const prev = r2.touching.get(id1) || 0;
        r2.touching.set(id1, prev + 1);
        if (prev === 0) world.pendingImpacts.push(id2);
      }
    }
  };
  listener.OnContactAdded = (b1, b2, m, s) => updateContact(b1, b2, m, s, true);
  listener.OnContactPersisted = (b1, b2, m, s) => updateContact(b1, b2, m, s, false);
  listener.OnContactRemoved = (pPair) => {
    const pair = J.wrapPointer(pPair, J.SubShapeIDPair);
    const id1 = pair.GetBody1ID().GetIndexAndSequenceNumber();
    const id2 = pair.GetBody2ID().GetIndexAndSequenceNumber();
    const r1 = world.contacts.get(id1);
    if (r1) {
      const c = r1.touching.get(id2);
      if (c > 1) r1.touching.set(id2, c - 1);
      else if (c === 1) r1.touching.delete(id2);
    }
    const r2 = world.contacts.get(id2);
    if (r2) {
      const c = r2.touching.get(id1);
      if (c > 1) r2.touching.set(id1, c - 1);
      else if (c === 1) r2.touching.delete(id1);
    }
  };
  return listener;
}
