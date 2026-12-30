#include "neutts.h"

#include <algorithm>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <fstream>
#include <iterator>
#include <map>
#include <mutex>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace {

constexpr int kEndOfRequest = 0;
constexpr char kBetweenFields = '\x1f';

using Fields = std::vector<std::string>;

std::mutex requests_lock;
std::condition_variable requests_came;
std::deque<Fields> requests;
std::set<uint32_t> stopped;

uint32_t id_of(const Fields & request) { return (uint32_t) std::strtoul(request.at(1).c_str(), nullptr, 10); }

void put_u32(uint32_t value) {
    const unsigned char bytes[4] = {(unsigned char) value, (unsigned char) (value >> 8), (unsigned char) (value >> 16), (unsigned char) (value >> 24)};
    std::fwrite(bytes, 1, 4, stdout);
}

void answer(uint32_t id, char kind, const void * payload, size_t size) {
    std::fputc(kind, stdout);
    put_u32(id);
    put_u32((uint32_t) size);
    if (size) std::fwrite(payload, 1, size, stdout);
    if (std::fflush(stdout) != 0) std::_Exit(0);
}

void answer(uint32_t id, char kind, const std::string & text) { answer(id, kind, text.data(), text.size()); }

void read_requests() {
    Fields request(1);
    for (int c; (c = std::fgetc(stdin)) != EOF;) {
        if (c == kBetweenFields) {
            request.emplace_back();
        } else if (c != kEndOfRequest) {
            request.back() += (char) c;
        } else {
            std::lock_guard<std::mutex> hold(requests_lock);
            if (request.front() == "stop") stopped.insert(id_of(request));
            else requests.push_back(request);
            requests_came.notify_one();
            request.assign(1, "");
        }
    }
    std::_Exit(0);
}

Fields next_request() {
    std::unique_lock<std::mutex> hold(requests_lock);
    requests_came.wait(hold, [] { return !requests.empty(); });
    Fields request = requests.front();
    requests.pop_front();
    return request;
}

bool is_stopped(uint32_t id) {
    std::lock_guard<std::mutex> hold(requests_lock);
    return stopped.count(id) > 0;
}

void check(neutts_status status) {
    if (status != NEUTTS_OK) throw std::runtime_error(neutts_last_error());
}

int send_sound(const float * samples, size_t count, void * user) {
    const uint32_t id = *static_cast<uint32_t *>(user);
    std::vector<int16_t> pcm(count);
    std::transform(samples, samples + count, pcm.begin(), [](float x) { return (int16_t) std::lround(std::clamp(x, -1.0f, 1.0f) * 32767.0f); });
    answer(id, 'S', pcm.data(), pcm.size() * sizeof(int16_t));
    return is_stopped(id) ? 0 : 1;
}

std::vector<float> floats_in(const std::string & path) {
    std::ifstream file(path, std::ios::binary);
    const std::string bytes((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
    if (bytes.empty()) throw std::runtime_error("the recording can't be read");
    std::vector<float> samples(bytes.size() / sizeof(float));
    std::copy_n(bytes.data(), samples.size() * sizeof(float), reinterpret_cast<char *>(samples.data()));
    return samples;
}

class Voices {
public:
    explicit Voices(neutts_model * model) : model_(model) {}

    const neutts_voice * open(const std::string & path, const std::string & words, const std::string & language) {
        neutts_voice *& voice = open_[{path, words, language}];
        if (!voice) check(neutts_voice_open(model_, path.c_str(), words.c_str(), language.c_str(), &voice));
        return voice;
    }

    void forget(const std::string & path) {
        for (auto at = open_.begin(); at != open_.end();) {
            if (at->first.front() != path) { ++at; continue; }
            neutts_voice_close(at->second);
            at = open_.erase(at);
        }
    }

private:
    neutts_model * model_;
    std::map<Fields, neutts_voice *> open_;
};

void speak(neutts_model * model, Voices & voices, const Fields & request) {
    uint32_t id = id_of(request);
    const std::string & language = request.at(2), & text = request.at(6);
    if (is_stopped(id)) return;
    const neutts_voice * voice = voices.open(request.at(3), request.at(4), request.at(5));
    neutts_stream_options options = neutts_stream_options_default();
    options.sentences = 1;
    neutts_audio * audio = nullptr;
    check(neutts_synthesize_stream_ex(model, voice, text.c_str(), language.c_str(), 0, &options, send_sound, nullptr, nullptr, &id, &audio));
    const bool cut_short = neutts_audio_cut_short(audio);
    neutts_audio_free(audio);
    if (cut_short) throw std::runtime_error("the sentence is longer than 30 seconds");
}

uint32_t copy(neutts_model * model, Voices & voices, const Fields & request) {
    const std::vector<float> samples = floats_in(request.at(3));
    const std::string & made = request.at(6);
    uint32_t warnings = 0;
    voices.forget(made);
    check(neutts_voice_create_ex(model, request.at(2).c_str(), samples.data(), samples.size(), NEUTTS_SAMPLE_RATE, request.at(4).c_str(),
                                 request.at(5).c_str(), made.c_str(), &warnings));
    return warnings;
}

}

int main(int argc, char ** argv) {
    if (argc != 5) {
        std::fprintf(stderr, "usage: tako-neutts <backbone> <decoder> <text data folder> <threads>\n");
        return 2;
    }
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    std::thread(read_requests).detach();

    neutts_options options = neutts_options_default();
    options.data_dir = argv[3];
    options.n_threads = std::atoi(argv[4]);
    neutts_model * model = nullptr;
    if (neutts_model_open(argv[1], argv[2], &options, &model) != NEUTTS_OK) {
        std::fprintf(stderr, "%s\n", neutts_last_error());
        std::_Exit(1);
    }
    Voices voices(model);
    answer(0, 'R', std::string("cpu") + kBetweenFields + "cpu");
    for (;;) {
        const Fields request = next_request();
        const uint32_t id = id_of(request);
        try {
            std::string warnings;
            if (request.front() == "copy") warnings = std::to_string(copy(model, voices, request));
            else speak(model, voices, request);
            answer(id, 'D', warnings);
        } catch (const std::exception & error) {
            answer(id, 'F', error.what());
        }
        std::lock_guard<std::mutex> hold(requests_lock);
        stopped.erase(id);
    }
}
