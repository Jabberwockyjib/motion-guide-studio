// Optional wrapper around one film. Ordinary builds still compile film.cpp directly.
#define main original_guide_main
#include CAMERA_FILM
#undef main

#include <charconv>
#include <map>
#include <sstream>

namespace camera_bridge {
int number(const char* text) {
    int n = 0;
    auto end = text + std::strlen(text);
    auto result = std::from_chars(text, end, n);
    if (result.ec != std::errc{} || result.ptr != end || n < 0)
        throw std::runtime_error("Expected a nonnegative frame, shot or option number");
    return n;
}

int duration() {
    int frames = 0;
    if (film.fps < 1 || film.fps > 240 || film.shots.empty())
        throw std::runtime_error("Check film FPS or shots");
    for (const Shot& shot : film.shots) {
        if (!shot.stage || shot.length < 1 || shot.length > 10000000 - frames)
            throw std::runtime_error("Invalid shot length or stage");
        frames += shot.length;
    }
    return frames;
}

// Evaluate the original stage to retain the actual look point, lens and roll
// at double precision. The GPU constants only store the resulting view basis.
void path(int shotNumber) {
    if (shotNumber < 1 || size_t(shotNumber) > film.shots.size())
        throw std::runtime_error("Shot index outside film");
    int k = shotNumber - 1, first = 0;
    for (int i = 0; i < k; ++i) first += film.shots[i].length;
    const auto& shot = film.shots[k];
    for (int local = 0; local < shot.length; ++local) {
        int frame = first + local;
        Beat t{frame, k, local, shot.length, film.fps, double(frame) / film.fps,
               double(local) / film.fps, double(local) / std::max(1, shot.length - 1)};
        Scene s;
        s.empty = false;
        s.triangles.reserve(30000);
        shot.stage(s, t);
        std::printf("%.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g\n",
                    s.cam.x, s.cam.y, s.cam.z, s.look.x, s.look.y, s.look.z,
                    s.lens, s.roll * (180. / pi));
    }
}

void mesh(int frame) {
    Constants c{};
    const Triangle* data = nullptr;
    int count = production::sample(frame, &c, &data);
    if (count < 0) throw std::runtime_error("Unable to evaluate geometry");
    // Little-endian float header followed by the renderer's 44-byte triangles.
    Float4 header[] = {c.sun, {c.low.v, c.vertical.w}, {c.high.v, 0.}};
    if (std::fwrite(header, sizeof(header), 1, stdout) != 1 ||
        (count && std::fwrite(data, sizeof(Triangle), count, stdout) != size_t(count)))
        throw std::runtime_error("Unable to write mesh");
}

struct View {
    Float4 origin, forward, horizontal;
    Float3 up;
};

// Precompute only edited frames before starting the renderer's worker threads.
std::map<int, View> views;

void load(const char* filename, int frames) {
    std::ifstream input(filename);
    if (!input) throw std::runtime_error("Unable to open camera overrides");
    std::string line;
    int row = 0;
    while (std::getline(input, line)) {
        ++row;
        if (line.find_first_not_of(" \t\r") == std::string::npos) continue;
        std::istringstream fields(line);
        std::string extra;
        int f;
        V eye, target;
        double lens, degrees;
        auto bad = [&] { return std::runtime_error("Invalid camera override on line " + std::to_string(row)); };
        if (!(fields >> f >> eye.x >> eye.y >> eye.z >> target.x >> target.y >> target.z
                     >> lens >> degrees) || (fields >> extra) || f < 0 || f >= frames || views.count(f))
            throw bad();
        const double pixels = lens * 1920 / 36., distance = (target - eye).len();
        const double limit = std::numeric_limits<float>::max();
        if (!(std::isfinite(degrees) && pixels >= std::numeric_limits<float>::min() && pixels <= limit &&
              std::abs(eye.x) <= limit && std::abs(eye.y) <= limit && std::abs(eye.z) <= limit &&
              distance >= 1e-10 && distance <= limit))
            throw bad();

        // Keep the same basis, roll convention, 36 mm sensor and near plane as film.hpp.
        V forward = (target - eye).unit(), right = forward.cross(Y).unit(), up = right.cross(forward);
        if (!(right.len() > .99)) throw bad();
        double roll = degrees * (pi / 180.);
        right = right * std::cos(roll) + up * std::sin(roll);
        views.emplace(f, View{{eye, distance}, {forward, .035}, {right, pixels}, right.cross(forward)});
    }
    if (input.bad()) throw std::runtime_error("Unable to read camera overrides");
}

int sample(int index, Constants* c, const Triangle** triangles) {
    int count = production::sample(index, c, triangles);
    if (count < 0) return count;
    auto it = views.find(index + production::first);
    if (it != views.end()) {
        const View& v = it->second;
        c->origin = v.origin;
        c->forward = v.forward;
        c->horizontal = v.horizontal;
        c->vertical.v = v.up; // Keep fog, sky, sun, shadows and pass from the original.
    }
    return count;
}
}

int main(int argc, char** argv) {
    using namespace camera_bridge;
    try {
        if (argc == 1 || argc == 5) return original_guide_main(argc, argv);
        const int frames = duration();
        if (argc == 3 && std::strcmp(argv[1], "--path") == 0) {
            path(number(argv[2]));
        } else if (argc == 3 && std::strcmp(argv[1], "--mesh") == 0) {
            int frame = number(argv[2]);
            if (frame >= frames) throw std::runtime_error("Frame outside film");
            mesh(frame);
        } else if (argc == 6) {
            production::first = number(argv[1]);
            int count = number(argv[2]), clean = number(argv[4]);
            production::pass = number(argv[3]);
            if (count < 1 || count > frames - production::first || production::pass > 3 || clean > 1)
                throw std::runtime_error("Check frame range, pass and clean flag");
            production::clean = clean != 0;
            load(argv[5], frames);
            return renderGuide(count, camera_bridge::sample);
        } else {
            throw std::runtime_error("Use --path SHOT, --mesh FRAME or render with an optional camera file");
        }
        return std::fflush(stdout) == 0 ? 0 : 1;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "%s\n", e.what());
        return 1;
    }
}
