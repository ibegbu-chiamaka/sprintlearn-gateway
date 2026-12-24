import { useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  CheckCircle,
  VideoOff,
  AlertTriangle,
  RotateCcw
} from "lucide-react";

interface Session {
  id: string;
  title: string;
  video_url: string | null;
  duration_minutes: number | null;
}

interface VideoPlayerProps {
  session: Session;
  isCompleted: boolean;
  onComplete: () => void;
}

type VideoSource =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "embed"; embedUrl: string; provider: "YouTube" | "Vimeo" }
  | { kind: "file"; url: string };

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be"
]);

const VIMEO_HOSTS = new Set([
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com"
]);

function parseVideoSource(rawUrl: string | null): VideoSource {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return { kind: "none" };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { kind: "invalid" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { kind: "invalid" };
  }

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  if (YOUTUBE_HOSTS.has(host)) {
    let videoId: string | null = null;
    if (host.endsWith("youtu.be")) {
      videoId = segments[0] ?? null;
    } else if (segments[0] === "watch") {
      videoId = url.searchParams.get("v");
    } else if (["embed", "shorts", "live", "v"].includes(segments[0])) {
      videoId = segments[1] ?? null;
    }
    if (!videoId || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
      return { kind: "invalid" };
    }
    return {
      kind: "embed",
      provider: "YouTube",
      embedUrl: `https://www.youtube.com/embed/${videoId}?rel=0`
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    // Handles vimeo.com/123456, player.vimeo.com/video/123456 and
    // vimeo.com/channels/<name>/123456 style URLs.
    const videoId = [...segments].reverse().find((s) => /^\d+$/.test(s));
    if (!videoId) return { kind: "invalid" };
    return {
      kind: "embed",
      provider: "Vimeo",
      embedUrl: `https://player.vimeo.com/video/${videoId}`
    };
  }

  // Anything else over http(s) is attempted as a direct media file
  // (covers .mp4/.webm/etc. as well as signed CDN URLs with no extension).
  // The <video> error handler surfaces a clear state if it cannot play.
  return { kind: "file", url: trimmed };
}

export default function VideoPlayer({ session, isCompleted, onComplete }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const source = parseVideoSource(session.video_url);

  // Reset all playback state whenever the session (or its video) changes.
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setShowControls(true);
    setVideoError(false);
    videoRef.current?.pause();
  }, [session.id, session.video_url]);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    if (isPlaying) {
      timeout = setTimeout(() => setShowControls(false), 3000);
    }
    return () => clearTimeout(timeout);
  }, [isPlaying, showControls]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => setIsPlaying(false));
    } else {
      video.pause();
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      const d = videoRef.current.duration;
      setDuration(Number.isFinite(d) ? d : 0);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    if (videoRef.current && Number.isFinite(time)) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const toggleFullscreen = () => {
    if (videoRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      } else {
        videoRef.current.requestFullscreen().catch(() => undefined);
      }
    }
  };

  const handleRetry = () => {
    setVideoError(false);
    setIsPlaying(false);
    setReloadCount((c) => c + 1);
  };

  const formatTime = (time: number): string => {
    if (!Number.isFinite(time) || time < 0) return "0:00";
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const renderPlaceholder = (icon: React.ReactNode, title: string, message: string) => (
    <div className="relative aspect-video bg-primary rounded-xl overflow-hidden flex flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="w-16 h-16 rounded-full bg-primary-foreground/10 flex items-center justify-center">
        {icon}
      </div>
      <p className="text-lg font-semibold text-primary-foreground">{title}</p>
      <p className="text-sm text-primary-foreground/70 max-w-md">{message}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      {source.kind === "none" &&
        renderPlaceholder(
          <VideoOff className="w-8 h-8 text-primary-foreground/70" />,
          "No video added",
          "Your instructor hasn't added a video for this session yet. You can still mark it as complete below."
        )}

      {source.kind === "invalid" &&
        renderPlaceholder(
          <AlertTriangle className="w-8 h-8 text-primary-foreground/70" />,
          "Video link isn't valid",
          "The video URL for this session could not be recognised. Please let your instructor know — you can still mark this session as complete below."
        )}

      {source.kind === "embed" && (
        <div className="relative aspect-video bg-primary rounded-xl overflow-hidden">
          <iframe
            key={`${session.id}-${source.embedUrl}`}
            src={source.embedUrl}
            title={`${session.title} (${source.provider} video)`}
            className="absolute inset-0 w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      )}

      {source.kind === "file" && (
        <div
          className="relative aspect-video bg-primary rounded-xl overflow-hidden group"
          onMouseMove={() => setShowControls(true)}
          onMouseLeave={() => isPlaying && setShowControls(false)}
        >
          <video
            key={`${session.id}-${reloadCount}`}
            ref={videoRef}
            src={source.url}
            className="w-full h-full object-cover"
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onError={() => {
              setVideoError(true);
              setIsPlaying(false);
            }}
            onClick={togglePlay}
          />

          {videoError ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-primary p-6 text-center">
              <AlertTriangle className="w-10 h-10 text-primary-foreground/70" />
              <p className="text-lg font-semibold text-primary-foreground">
                This video couldn't be loaded
              </p>
              <p className="text-sm text-primary-foreground/70 max-w-md">
                The video file may be unavailable or in a format your browser
                can't play. Try again, or mark the session as complete below.
              </p>
              <Button variant="sprint" size="sm" onClick={handleRetry}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Try again
              </Button>
            </div>
          ) : (
            <>
              {/* Play overlay */}
              {!isPlaying && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="absolute inset-0 flex items-center justify-center bg-primary/50"
                >
                  <button
                    onClick={togglePlay}
                    aria-label="Play video"
                    className="w-20 h-20 rounded-full bg-sprint flex items-center justify-center glow-sprint-lg hover:scale-110 transition-transform"
                  >
                    <Play className="w-8 h-8 text-sprint-foreground ml-1" />
                  </button>
                </motion.div>
              )}

              {/* Controls */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: showControls ? 1 : 0 }}
                className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-primary/90 to-transparent p-4"
              >
                <div className="mb-3">
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    value={currentTime}
                    onChange={handleSeek}
                    aria-label="Seek"
                    className="w-full h-1 bg-primary-foreground/30 rounded-full appearance-none cursor-pointer
                      [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3
                      [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-sprint"
                    style={{
                      background: `linear-gradient(to right, hsl(var(--sprint)) ${progress}%, hsl(var(--primary-foreground) / 0.3) ${progress}%)`
                    }}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <button
                      onClick={togglePlay}
                      aria-label={isPlaying ? "Pause video" : "Play video"}
                      className="text-primary-foreground hover:text-sprint transition-colors"
                    >
                      {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
                    </button>

                    <button
                      onClick={toggleMute}
                      aria-label={isMuted ? "Unmute video" : "Mute video"}
                      className="text-primary-foreground hover:text-sprint transition-colors"
                    >
                      {isMuted ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
                    </button>

                    <span className="text-sm text-primary-foreground">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                  </div>

                  <button
                    onClick={toggleFullscreen}
                    aria-label="Toggle fullscreen"
                    className="text-primary-foreground hover:text-sprint transition-colors"
                  >
                    <Maximize className="w-6 h-6" />
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </div>
      )}

      {/* Session Info — mark-complete stays available even with no/broken video */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">{session.title}</h2>
          {session.duration_minutes != null && session.duration_minutes > 0 && (
            <p className="text-sm text-muted-foreground">
              Duration: {session.duration_minutes} minutes
            </p>
          )}
        </div>

        {isCompleted ? (
          <div className="flex items-center gap-2 text-success">
            <CheckCircle className="w-5 h-5" />
            <span className="font-medium">Completed</span>
          </div>
        ) : (
          <Button variant="sprint" onClick={onComplete}>
            <CheckCircle className="w-4 h-4 mr-2" />
            Mark as Complete
          </Button>
        )}
      </div>
    </div>
  );
}
