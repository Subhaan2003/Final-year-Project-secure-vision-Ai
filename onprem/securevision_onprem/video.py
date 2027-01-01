"""Reads the video of one camera (RTSP over TCP). Knows nothing about the backend or the AI.

Size, frame rate and address are whatever the camera uses. Errors of the video library contain the
camera's password, so they never leave this module.
"""

import re
from collections.abc import Iterator
from fractions import Fraction
from types import TracebackType
from typing import Self

import av
import av.logging
from av.codec.context import CodecContext
from av.packet import Packet
from av.video.codeccontext import VideoCodecContext
from av.video.frame import VideoFrame
from av.video.stream import VideoStream as AvVideoStream

from securevision_onprem.models import Connection

type VideoPacket = Packet[AvVideoStream]

av.logging.set_level(None)  # its messages contain addresses

# Only the picture: the camera's sound is never requested. Look at most 1 second (in microseconds) at the
# video before starting.
OPTIONS = {"rtsp_transport": "tcp", "allowed_media_types": "video", "analyzeduration": "1000000"}
OPEN_TIMEOUT = 10.0
# No video for this long means that the connection is lost.
READ_TIMEOUT = 10.0


# The H.264 "sequence parameter set" says how large the picture is. Cameras send it before a complete picture.
_PARAMETERS = re.compile(rb"\x00\x00\x01([\x07\x27\x47\x67].+?)(?=\x00\x00[\x00\x01]|$)", re.DOTALL)
_LOOK_IN_FIRST = 1000


class VideoLost(Exception):
    """The video could not be opened, or it stopped. Has no text on purpose."""


class VideoStream:
    def __init__(self, connection: Connection, open_timeout: float = OPEN_TIMEOUT,
                 read_timeout: float = READ_TIMEOUT) -> None:
        try:
            self._container = av.open(connection.url_with_login(), options=OPTIONS,
                                      timeout=(open_timeout, read_timeout))
        except (av.FFmpegError, OSError, ValueError):
            raise VideoLost from None
        stream = next((s for s in self._container.streams.video if s.codec_context.name == "h264"), None)
        if stream is None:
            self.close()
            raise VideoLost
        self._stream: AvVideoStream = stream

    def packets(self) -> Iterator[VideoPacket]:
        """Compressed video as it arrives. Ends with VideoLost, never silently."""
        try:
            for packet in self._container.demux(self._stream):
                if packet.size:
                    yield packet
        except (av.FFmpegError, OSError, ValueError):
            raise VideoLost from None
        raise VideoLost

    def forget_pictures(self) -> None:
        """Before decoding starts again after a pause."""
        self._stream.codec_context.flush_buffers()

    def close(self) -> None:
        self._container.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, kind: type[BaseException] | None, error: BaseException | None,
                 trace: TracebackType | None) -> None:
        self.close()


def picture_format(packet: VideoPacket) -> bytes | None:
    """Changes when the picture gets another size or shape, e.g. because a phone was turned. None: not in here."""
    found = _PARAMETERS.search(bytes(memoryview(packet)[:_LOOK_IN_FIRST])) if packet.is_keyframe else None
    return found[1] if found else None


def pictures(packet: VideoPacket) -> list[VideoFrame]:
    """Decodes one packet. A damaged one gives no picture."""
    try:
        return [f for f in packet.decode() if isinstance(f, VideoFrame)]
    except (av.FFmpegError, ValueError):
        return []


def to_jpeg(picture: VideoFrame) -> bytes | None:
    """In the size and shape that the camera sends."""
    try:
        encoder = CodecContext.create("mjpeg", "w")
        assert isinstance(encoder, VideoCodecContext)  # noqa: S101
        encoder.width, encoder.height, encoder.pix_fmt = picture.width, picture.height, "yuvj420p"
        encoder.time_base = Fraction(1, 25)
        encoder.options = {"qmin": "3", "qmax": "6"}
        frame = picture.reformat(format="yuvj420p")
        frame.pts = None
        return b"".join(bytes(packet) for packet in [*encoder.encode(frame), *encoder.encode(None)]) or None
    except (av.FFmpegError, ValueError):
        return None
