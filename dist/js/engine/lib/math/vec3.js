// 공식은 three.js r187(MIT)을 따른다. Only the shot geometry subset.
export class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set( x, y, z ) {
    if ( z === undefined ) z = this.z;
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  copy( v ) {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }
  clone() {
    return new Vec3( this.x, this.y, this.z );
  }
  add( v ) {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }
  sub( v ) {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }
  addScaledVector( v, s ) {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }
  lerp( v, alpha ) {
    this.x += ( v.x - this.x ) * alpha;
    this.y += ( v.y - this.y ) * alpha;
    this.z += ( v.z - this.z ) * alpha;
    return this;
  }
  normalize() {
    return this.divideScalar( this.length() || 1 );
  }
  length() {
    return Math.sqrt( this.x * this.x + this.y * this.y + this.z * this.z );
  }
  lengthSq() {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  dot( v ) {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  distanceTo( v ) {
    return Math.sqrt( this.distanceToSquared( v ) );
  }
  distanceToSquared( v ) {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  divideScalar( scalar ) {
    return this.multiplyScalar( 1 / scalar );
  }
  multiplyScalar( scalar ) {
    this.x *= scalar;
    this.y *= scalar;
    this.z *= scalar;
    return this;
  }
  subVectors( a, b ) {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }
  applyMatrix4( m ) {
    const x = this.x, y = this.y, z = this.z;
    const e = m.elements;
    const w = 1 / ( e[ 3 ] * x + e[ 7 ] * y + e[ 11 ] * z + e[ 15 ] );
    this.x = ( e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ] ) * w;
    this.y = ( e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ] ) * w;
    this.z = ( e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ] ) * w;
    return this;
  }
  fromArray( array, offset = 0 ) {
    this.x = array[ offset ];
    this.y = array[ offset + 1 ];
    this.z = array[ offset + 2 ];
    return this;
  }
  toArray( array = [], offset = 0 ) {
    array[ offset ] = this.x;
    array[ offset + 1 ] = this.y;
    array[ offset + 2 ] = this.z;
    return array;
  }
}

const _startP = new Vec3(), _startEnd = new Vec3();
export class Segment3 {
  constructor() { this.start = new Vec3(); this.end = new Vec3(); }
  set( start, end ) {
    this.start.copy( start );
    this.end.copy( end );
    return this;
  }
  closestPointToPointParameter( point, clampToLine ) {
    _startP.subVectors( point, this.start );
    _startEnd.subVectors( this.end, this.start );
    const startEnd2 = _startEnd.dot( _startEnd );
    if ( startEnd2 === 0 ) return 0;
    const startEnd_startP = _startEnd.dot( _startP );
    let t = startEnd_startP / startEnd2;
    if ( clampToLine ) {
      t = Math.max( 0, Math.min( 1, t ) );
    }
    return t;
  }
  closestPointToPoint( point, clampToLine, target ) {
    const t = this.closestPointToPointParameter( point, clampToLine );
    return target.subVectors( this.end, this.start ).multiplyScalar( t ).add( this.start );
  }
}
