# Shrink the images embedded in a GLB to a longest side (same format, the
# rest of the file untouched). An uncompressed 4096² texture is 85 MB on the
# GPU with mipmaps, 2048² is 21 MB.
# python -I glb-texture-size.py ffmpeg.exe in.glb out.glb 2048 [image name ...]
import json, struct, subprocess, sys
ff, src, dst, side, names = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5:]
raw = open(src, "rb").read()
jlen = struct.unpack_from("<I", raw, 12)[0]
J = json.loads(raw[20:20 + jlen])
b0 = 20 + jlen + 8
BIN = raw[b0:b0 + struct.unpack_from("<I", raw, 20 + jlen)[0]]
swap = {}
for im in J.get("images", []):
    if "bufferView" not in im or (names and im.get("name") not in names): continue
    v = J["bufferViews"][im["bufferView"]]
    data = BIN[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]
    codec = ["-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe"] if im["mimeType"] == "image/jpeg" else ["-c:v", "png", "-f", "image2pipe"]
    scale = "scale='if(gt(iw,ih),min(iw,%d),-2)':'if(gt(iw,ih),-2,min(ih,%d))':flags=lanczos" % (side, side)
    out = subprocess.run([ff, "-v", "error", "-i", "pipe:0", "-vf", scale, *codec, "pipe:1"], input=data, capture_output=True, check=True).stdout
    if len(out) < len(data):
        swap[im["bufferView"]] = out
        print(im.get("name"), len(data), "->", len(out), "bytes")
new = bytearray()
for i, v in enumerate(J["bufferViews"]):
    data = swap.get(i, BIN[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
    while len(new) % 4: new.append(0)
    v["byteOffset"] = len(new); v["byteLength"] = len(data); new.extend(data)
while len(new) % 4: new.append(0)
J["buffers"] = [{"byteLength": len(new)}]
js = json.dumps(J, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
open(dst, "wb").write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(new)) + struct.pack("<I4s", len(js), b"JSON") + js
                      + struct.pack("<I4s", len(new), b"BIN\0") + bytes(new))
print(len(raw), "->", 28 + len(js) + len(new), "bytes")
