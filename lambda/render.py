# /// script
# requires-python = ">=3.11"
# dependencies = ["moderngl>=5.10", "numpy>=2", "pillow>=11"]
# ///
"""uv run lambda/render.py [--digital] [--still]   # standalone OpenGL 3.3, no window"""

import argparse
from itertools import combinations
from pathlib import Path

import moderngl as gl
import numpy as np
from PIL import Image, ImageOps, ImageSequence

HERE = Path(__file__).resolve().parent
SIZE = (560, 1024)
SCALE = 2
FRAMES, DELAY_MS = 150, 40
# +Y points down the image, +Z toward the camera. The lens looks at HEAD.
HEAD = (304, 277)
RADIUS = 182
ELONGATION = 1.48
FOCAL_LENGTH = 2150
TILT = 67  # roll of the head in degrees
AXIS = np.array([-0.145, 0.844, -0.516], dtype=float)
NECK, TIP = 305, 785  # distances from the head center before compression
RINGS = 28
STROKE = 153
SEED = 706
THUMBNAIL_SIZE = (440, 220)  # Twice the README cell dimensions.
DIGITAL_RINGS = 18
HALO = 1.0  # Scattered silver light around the silhouette.
FOOT_ANGLES = np.arange(5, dtype=float) * (2 * np.pi / 5) + 0.26
GRAIN = 1.0  # Set to zero for the smooth metal finish.
DIGITAL_TINT = (1.0, 1.0, 1.0)  # Linear RGB for the shell, shaft and feet
# Radius and axial offset at the hub, bend and foot tip.
FOOT = ((14, 25), (96, 61), (114, 140))


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def shell():
    # Put a fivefold vertex at the neck, then roll the shell around that axis.
    axis = unit(AXIS)
    side = unit(np.cross([0, 0, 1], axis))
    up = np.cross(axis, side)
    vertices = [axis]
    for theta in np.deg2rad(np.arange(5, dtype=float) * 72 + TILT):
        vertices.append(unit(axis + 2 * (np.cos(theta) * side + np.sin(theta) * up)))
    vertices.extend(-np.array(vertices))
    faces = []
    for a, b, c in combinations(vertices, 3):
        if min(a @ b, b @ c, c @ a) > 0:
            faces.append((unit(a + b + c), a, unit(b - a)))
    return np.array(faces, dtype="f4").transpose(1, 0, 2)


def tail(digital):
    ring_count = DIGITAL_RINGS if digital else RINGS
    # Local Z runs down the shaft. Build the tip and its swept fibers in the
    # same coordinate system so they can turn together as a rigid assembly.
    meshes, triangles = [], []

    rotating = False

    def surface(pos, intensity, accent=0.0):
        rows, sides, _ = pos.shape
        normal = unit(
            np.cross(np.roll(pos, -1, 1) - np.roll(pos, 1, 1), np.gradient(pos, axis=0))
        )
        band, tint = np.broadcast_arrays(intensity, accent, pos[..., 0])[:2]
        offset = sum(len(m) for m in meshes)
        vertices = np.concatenate(
            (
                pos,
                normal,
                band[..., None],
                tint[..., None],
                np.full((rows, sides, 1), rotating, dtype=float),
            ),
            axis=2,
        )
        meshes.append(vertices.reshape(-1, 9))
        a = np.arange(rows * sides).reshape(-1, sides)[:-1] + offset
        b = np.roll(a, -1, 1)
        triangles.append(
            np.stack([a, b, b + sides, a, b + sides, a + sides], axis=2).ravel()
        )

    angle = np.arange(64, dtype=float)[None, :] * (np.pi / 32)

    def rings(depth, radius, band, tint=0.0):
        x, y, z = np.broadcast_arrays(
            radius * np.cos(angle), radius * np.sin(angle), depth
        )
        surface(np.stack([x, y, z], axis=2), band, tint)

    # The end fittings are rigid. Only the rings between them close up.
    def fitting(origin, profile):
        z, r, b, t = np.array(profile, dtype=float).T[:, :, None]
        rings(
            origin + z,
            r * 0.66 if digital else r * (1 + 0.048 * np.cos(6 * angle)),
            b,
            t,
        )

    fitting(
        NECK,
        [
            (-92, 30, 0.4, 0),
            (-52, 38, 0.65, 0),
            (-43, 42, 0.9, 0),
            (-36, 41, 0.7, 0),
            (-33, 32, 0.3, 0),
            (-28, 32, 0.45, 1),
            (-26, 38, 0.7, 0),
            (-20, 37, 0.88, 0),
            (-16, 27, 0.45, 0),
            (-11, 27, 0.4, 0),
            (-8, 31, 0.9, 0),
            (-3, 31, 0.6, 0),
            (0, 23, 0.4, 0),
        ],
    )
    z = np.linspace(NECK - 1, TIP + 1, ring_count * 16 + 1, dtype=float)[:, None]
    phase = (z - NECK) * 2 * np.pi * ring_count / (TIP - NECK)
    rib = 0.5 + 0.5 * np.cos(phase)
    if digital:
        rings(z, 15.5 + 0.32 * rib, rib, 0.0)
    else:
        flutes = np.cos(6 * angle + 0.032 * z)
        rings(
            z,
            23 + 3.6 * rib + 1.5 * flutes,
            0.26 + 0.67 * rib,
            0.09 * (1 + flutes) * rib,
        )
    rotating = True
    fitting(
        TIP,
        [
            (0, 23, 0.46, 0),
            (2, 30, 0.9, 0),
            (9, 31, 0.68, 0),
            (11, 23, 0.24, 0),
            (16, 23, 0.54, 0.9),
            (20, 33, 0.95, 0),
            (29, 35, 0.62, 0),
            (35, 30, 0.7, 0),
            (40, 15, 0.38, 0),
            (50, 12, 0.74, 0),
            (55, 7, 0.55, 0.45),
            (96, 3, 0.6, 0.4),
            (100, 0.5, 0.9, 1),
        ],
    )

    # The near and far fibers cross in projection. One mint tip makes a
    # complete revolution easy to follow even when the shaft is moving.
    t = np.linspace(0, 1, 133 if digital else 132, dtype=float)[:, None]
    phi = np.arange(16, dtype=float)[None, :] * np.pi / 8
    for i, a in enumerate(FOOT_ANGLES):
        if digital:
            # Keep the two segments in a single radial plane as the hub rotates.
            radii, offsets = np.array(FOOT, dtype=float).T
            r = np.interp(t, [0, 0.5, 1], radii)
            depth = TIP + np.interp(t, [0, 0.5, 1], offsets)
        else:
            a += 0.78 * t**2
            r = 21 + 98 * (1 - (1 - t) ** 2)
            depth = TIP + 25 + 120 * t**1.45
        center = np.hstack([r * np.cos(a), r * np.sin(a), depth])
        tangent = unit(np.gradient(center, axis=0))
        side = unit(np.cross([0, 0, 1], tangent))
        front = np.cross(tangent, side)
        bulb = np.exp(-(((t - 0.969) / 0.027) ** 2))
        width = (
            (2.2 - 0.96 * t + 2.3 * bulb) if digital else (6.8 - 4.9 * t + 3.6 * bulb)
        )
        width *= np.minimum(1.0, 0.02 + 35 * (1 - t))
        normal = (
            side[:, None] * np.cos(phi)[..., None]
            + front[:, None] * np.sin(phi)[..., None]
        )
        surface(
            center[:, None] + normal * width[..., None],
            0.0 if digital else 0.68 + 0.23 * np.cos(43 * t),
            (0.8 if i == 0 else 0.16) * (bulb + 0.38 * t**2),
        )
    return np.concatenate(meshes).astype("f4"), np.concatenate(triangles).astype("u4")


QUAD = """#version 330
out vec2 uv;
void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(2.*uv-1., 0., 1.);
}
"""


def renderer(digital=False):
    ctx = gl.create_standalone_context()
    size = tuple(s * SCALE for s in SIZE)
    base = ctx.texture(size, 4, dtype="f2")
    scene = ctx.texture(size, 4, dtype="f2")
    depth = ctx.depth_texture(size)
    depth.compare_func = ""
    depth.filter = (gl.NEAREST, gl.NEAREST)
    still = ctx.framebuffer([base], depth)
    halo = ctx.texture(tuple(v // 2 for v in SIZE), 1, dtype="f2")
    halo.repeat_x = halo.repeat_y = False
    volume = ctx.framebuffer([halo])
    volume.clear()
    lit = ctx.framebuffer([scene])
    result = ctx.simple_framebuffer(SIZE)

    # Project the genome and its SDF window onto the same head-to-tail axis.
    dx, dy = unit(AXIS[:2]) if digital else (0.965, 0.262)

    def program(name, vertex=QUAD):
        p = ctx.program(vertex_shader=vertex, fragment_shader=(HERE / name).read_text())
        for key, value in {
            "digital": digital,
            "genomeBasis": (dx, -dy, dy, dx),
            "grain": GRAIN if digital else 0.0,
            "surface": 1,
            "scattering": 2,
            "haloStrength": HALO if digital else 0.0,
            "tint": DIGITAL_TINT,
            "res": SIZE,
            "head": HEAD,
            "radius": RADIUS,
            "seed": SEED,
            "axis": tuple(unit(AXIS)),
            "elongation": ELONGATION,
            "focal": FOCAL_LENGTH,
            "neck": NECK,
            "tip": TIP,
        }.items():
            if key in p:
                p[key] = value
        return p

    body = program("shell.frag")
    faces = shell()
    if digital:
        fog = program("volume.frag")
        fog["plane"].write(faces[0].tobytes())
        fog["foot"].write(np.array(FOOT, dtype="f4").tobytes())
        march = ctx.vertex_array(fog, [])
    for key, values in zip(["plane", "corner", "edge"], faces):
        body[key].write(values.tobytes())
    shell_mesh = ctx.vertex_array(body, [])
    tube = program("tail.frag", (HERE / "tail.vert").read_text())
    vertices, indices = tail(digital)
    tail_mesh = ctx.vertex_array(
        tube,
        [(ctx.buffer(vertices), "3f 3f 3f", "position", "normal", "param")],
        ctx.buffer(indices),
    )
    dna = program("genome.frag")
    animate = ctx.vertex_array(dna, [])
    finish = ctx.vertex_array(program("light.frag"), [])

    def frame(i):
        time = (i % FRAMES) / FRAMES
        # Two smooth contractions for one full turn.
        amount = 0.5 - 0.5 * np.cos(4 * np.pi * time)
        tube["travel"] = STROKE * amount
        tube["turn"] = 2 * np.pi * time
        still.use()
        still.clear()
        ctx.enable(gl.DEPTH_TEST)
        shell_mesh.render(vertices=3)
        tail_mesh.render()
        ctx.disable(gl.DEPTH_TEST)
        if digital:
            angles = FOOT_ANGLES + 2 * np.pi * time
            fog["spoke"].write(
                np.stack([np.cos(angles), np.sin(angles)], axis=1)
                .astype("f4")
                .tobytes()
            )
            fog["travel"] = STROKE * amount
            volume.use()
            depth.use(0)
            march.render(vertices=3)
        lit.use()
        base.use(0)
        dna["time"] = time
        animate.render(vertices=3)
        scene.build_mipmaps(max_level=7)
        result.use()
        scene.use(0)
        base.use(1)
        halo.use(2)
        finish.render(vertices=3)
        return Image.frombytes("RGB", SIZE, result.read(alignment=1))

    return frame


def readme_thumbnail(source):
    """Frame the upright loop sideways and center-crop the empty margins."""
    with Image.open(source) as animation:

        def frames():
            for frame in ImageSequence.Iterator(animation):
                sideways = frame.transpose(Image.Transpose.ROTATE_90)
                yield ImageOps.fit(
                    sideways, THUMBNAIL_SIZE, method=Image.Resampling.LANCZOS
                )

        preview = frames()
        next(preview).save(
            "lambda-readme.webp",
            save_all=True,
            append_images=preview,
            duration=DELAY_MS,
            loop=0,
            lossless=True,
            method=2,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--still", type=int, nargs="?", const=0)
    parser.add_argument(
        "--digital", action="store_true", help="Render the minimal point-grid style"
    )
    parser.add_argument(
        "--thumbnail",
        action="store_true",
        help="Rebuild the README thumbnail from lambda-digital.webp",
    )
    args = parser.parse_args()
    if args.thumbnail:
        readme_thumbnail("lambda-digital.webp")
        raise SystemExit(0)
    render = renderer(args.digital)
    output = "lambda-digital" if args.digital else "lambda-upright"
    if args.still is not None:
        render(args.still).save(f"{output}.png")
    else:

        def frames():
            for i in range(1, FRAMES):
                if i % 20 == 0:
                    print(f"Frame {i} / {FRAMES}", flush=True)
                yield render(i)

        render(0).save(
            f"{output}.webp",
            save_all=True,
            append_images=frames(),
            loop=0,
            duration=DELAY_MS,
            # Lossless deltas keep the stationary grain intact under the moving glow.
            lossless=args.digital,
            quality=75 if args.digital else 93,
            method=3 if args.digital else 4,
        )
        if args.digital:
            readme_thumbnail(f"{output}.webp")
