import Foundation
import UIKit
import AVFoundation

enum DataURLCodec {
    private static let imageCache = NSCache<NSString, UIImage>()

    static func parse(_ dataUrl: String) -> (mimeType: String, data: Data)? {
        guard dataUrl.hasPrefix("data:"),
              let comma = dataUrl.firstIndex(of: ",") else {
            return nil
        }
        let header = String(dataUrl[dataUrl.index(dataUrl.startIndex, offsetBy: 5)..<comma])
        let payload = String(dataUrl[dataUrl.index(after: comma)...])
        guard header.contains(";base64"),
              let data = Data(base64Encoded: payload, options: .ignoreUnknownCharacters) else {
            return nil
        }
        let mime = header.components(separatedBy: ";").first ?? "application/octet-stream"
        return (mime, data)
    }

    static func encode(data: Data, mimeType: String) -> String {
        "data:\(mimeType);base64,\(data.base64EncodedString())"
    }

    static func cachedImage(forKey key: String, dataUrl: String?) -> UIImage? {
        if let hit = imageCache.object(forKey: key as NSString) {
            return hit
        }
        guard let dataUrl, let parsed = parse(dataUrl), let image = UIImage(data: parsed.data) else {
            return nil
        }
        imageCache.setObject(image, forKey: key as NSString)
        return image
    }

    static func prepareImage(_ rawData: Data, fileName: String = "photo.jpg") -> (dataUrl: String, meta: MediaMeta)? {
        guard let image = UIImage(data: rawData) else { return nil }
        let maxSide: CGFloat = 1280
        let size = image.size
        let scale = min(1.0, maxSide / max(size.width, size.height))
        let targetSize = CGSize(width: max(1, (size.width * scale).rounded()), height: max(1, (size.height * scale).rounded()))
        let renderer = UIGraphicsImageRenderer(size: targetSize)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
        guard let jpeg = resized.jpegData(compressionQuality: 0.72) else { return nil }
        let meta = MediaMeta(
            fileName: fileName,
            mimeType: "image/jpeg",
            sizeBytes: jpeg.count,
            width: Int(targetSize.width),
            height: Int(targetSize.height)
        )
        return (encode(data: jpeg, mimeType: "image/jpeg"), meta)
    }
}

@MainActor
final class AudioRecorderManager: NSObject, ObservableObject {
    @Published var isRecording = false
    @Published var elapsedSeconds: Double = 0
    @Published var bars: [Double] = Array(repeating: 0.2, count: 18)

    private var recorder: AVAudioRecorder?
    private var timer: Timer?
    private var startedAt: Date?
    private var outputURL: URL?
    private var waveformSamples: [Int] = []

    func start() async throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try session.setActive(true)

        let granted = await withCheckedContinuation { continuation in
            session.requestRecordPermission { ok in
                continuation.resume(returning: ok)
            }
        }
        guard granted else {
            throw APIError(status: 0, message: "请在系统设置中允许访问麦克风")
        }

        let url = FileManager.default.temporaryDirectory.appendingPathComponent("voice-\(UUID().uuidString).m4a")
        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 24000,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
        ]
        let rec = try AVAudioRecorder(url: url, settings: settings)
        rec.isMeteringEnabled = true
        rec.prepareToRecord()
        rec.record()

        recorder = rec
        outputURL = url
        startedAt = Date()
        elapsedSeconds = 0
        waveformSamples = []
        bars = Array(repeating: 0.2, count: 18)
        isRecording = true

        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.sampleMeter()
            }
        }
    }

    func cancel() {
        timer?.invalidate()
        timer = nil
        recorder?.stop()
        recorder = nil
        if let url = outputURL {
            try? FileManager.default.removeItem(at: url)
        }
        outputURL = nil
        isRecording = false
        elapsedSeconds = 0
    }

    func finish() -> (dataUrl: String, meta: MediaMeta)? {
        timer?.invalidate()
        timer = nil
        let duration = max(1.0, elapsedSeconds)
        recorder?.stop()
        recorder = nil
        isRecording = false
        elapsedSeconds = 0

        guard let url = outputURL, let data = try? Data(contentsOf: url) else {
            return nil
        }
        try? FileManager.default.removeItem(at: url)
        outputURL = nil

        let waveform = waveformSamples.suffix(24).map(String.init).joined()
        let meta = MediaMeta(
            fileName: "voice.m4a",
            mimeType: "audio/mp4",
            sizeBytes: data.count,
            durationSec: duration,
            waveform: waveform.isEmpty ? "3574864795368453" : waveform
        )
        return (DataURLCodec.encode(data: data, mimeType: "audio/mp4"), meta)
    }

    private func sampleMeter() {
        guard let rec = recorder, let startedAt else { return }
        rec.updateMeters()
        let power = rec.averagePower(forChannel: 0)
        let normalized = max(0.12, min(1.0, Double((power + 52) / 52)))
        elapsedSeconds = Date().timeIntervalSince(startedAt)
        bars.removeFirst()
        bars.append(normalized)
        waveformSamples.append(min(9, max(1, Int((normalized * 9).rounded()))))
        if elapsedSeconds >= 60 {
            _ = finish()
        }
    }
}

@MainActor
final class AudioPlayerManager: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published var playingMediaId: String?
    @Published var progress: Double = 0
    @Published var playbackRate: Float = 1.0

    private var player: AVAudioPlayer?
    private var timer: Timer?

    func toggle(mediaId: String, data: Data) {
        if playingMediaId == mediaId, let player {
            if player.isPlaying {
                player.pause()
                stopTimer()
                playingMediaId = nil
                return
            }
        }
        stop()
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default)
            try session.setActive(true)
            let p = try AVAudioPlayer(data: data)
            p.enableRate = true
            p.rate = playbackRate
            p.delegate = self
            p.play()
            player = p
            playingMediaId = mediaId
            progress = 0
            timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
                Task { @MainActor [weak self] in
                    guard let self, let pl = self.player, pl.duration > 0 else { return }
                    self.progress = pl.currentTime / pl.duration
                }
            }
        } catch {
            playingMediaId = nil
        }
    }

    func cycleRate() {
        if playbackRate == 1.0 { playbackRate = 1.5 }
        else if playbackRate == 1.5 { playbackRate = 2.0 }
        else { playbackRate = 1.0 }
        player?.rate = playbackRate
    }

    func stop() {
        stopTimer()
        player?.stop()
        player = nil
        playingMediaId = nil
        progress = 0
    }

    private func stopTimer() {
        timer?.invalidate()
        timer = nil
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            self?.stop()
        }
    }
}
