# Nexus

A real-time tracker that shows live aircraft on a 3D globe or 2D map, for a region the
user picks and for one aircraft the user follows.

## Aircraft and their state

**Aircraft**:
A single airframe, identified by its ICAO 24-bit transponder address (icao24).
_Avoid_: Flight, plane, entity

**Flight**:
A planned route flown by an aircraft; one aircraft flies several flights a day. Nexus
does not model flights yet.
_Avoid_: Using "flight" to mean an aircraft

**Fix**:
The known state of an aircraft (position, altitude, heading, speed) as reported at one
moment.
_Avoid_: Snapshot, state, update, report

**Baseline**:
The most recent fix for an aircraft, from which its current state is predicted until
the next fix arrives.

## Where the user looks

**Region**:
A circle on the map that the user chooses; nexus shows the aircraft inside it. It
moves only when the user picks a new one, not when the camera moves.
_Avoid_: Area, viewport, bounds

**Selected**:
The aircraft the user has singled out to see its details; at most one at a time.
Any aircraft can be selected, tracked or not.
_Avoid_: Active, focused

**Tracked**:
The aircraft the camera is locked onto and follows; at most one at a time.
_Avoid_: Followed, watched, focused
