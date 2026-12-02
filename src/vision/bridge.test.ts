import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildStreamUrl, emptyNetworkForm, hostOf, parseAddress } from "./bridge.ts";

const form = (patch: Partial<typeof emptyNetworkForm>) => ({ ...emptyNetworkForm, ...patch });

describe("network camera addresses", () => {
  it("builds a brand's stream address from the IP and login", () => {
    assert.equal(buildStreamUrl(form({ brand: "tapo", address: "192.168.1.20", username: "cam", password: "pw" })), "rtsp://cam:pw@192.168.1.20:554/stream1");
    assert.equal(buildStreamUrl(form({ brand: "tapo", address: "192.168.1.20", stream: "sub" })), "rtsp://192.168.1.20:554/stream2");
    assert.equal(buildStreamUrl(form({ brand: "hikvision", address: "10.0.0.5:8554", username: "admin", password: "x" })), "rtsp://admin:x@10.0.0.5:8554/Streaming/Channels/101");
  });

  it("escapes characters in a password that would break the address", () => {
    const url = buildStreamUrl(form({ brand: "reolink", address: "192.168.1.9", username: "admin", password: "p@ss:w/rd#1" }))!;
    assert.equal(url, "rtsp://admin:p%40ss%3Aw%2Frd%231@192.168.1.9:554/h264Preview_01_main");
    assert.equal(hostOf(url), "192.168.1.9");
  });

  it("accepts common ways of typing an address, and rejects the rest", () => {
    assert.deepEqual(parseAddress(" 192.168.1.20 "), { host: "192.168.1.20", port: 554 });
    assert.deepEqual(parseAddress("rtsp://cam.local:8554/"), { host: "cam.local", port: 8554 });
    assert.equal(parseAddress(""), null);
    assert.equal(parseAddress("192.168.1.20:99999"), null);
    assert.equal(parseAddress("192.168.1.20/stream1"), null);
    assert.equal(buildStreamUrl(form({ brand: "tapo", address: "" })), null);
  });

  it("takes a pasted address as is, if it's a stream address", () => {
    assert.equal(buildStreamUrl(form({ brand: "other", url: " rtsp://u:p@cam:554/live " })), "rtsp://u:p@cam:554/live");
    assert.equal(buildStreamUrl(form({ brand: "other", url: "http://cam/video.mjpg" })), "http://cam/video.mjpg");
    assert.equal(buildStreamUrl(form({ brand: "other", url: "file:///etc/passwd" })), null);
    assert.equal(buildStreamUrl(form({ brand: "other", url: "192.168.1.20" })), null);
  });
});
