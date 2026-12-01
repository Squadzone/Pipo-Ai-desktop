/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7e5eb42b'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "25c2e47cd78dc8aad8cff40c01bff833"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e260ecf3f7cf66ae5c061c685a928e2d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "9ae1eec17b28268be48c9f71af65ece3"
  }, {
    "url": "index.html",
    "revision": "b3bf870e2b46553fbb48baf6f712eb38"
  }, {
    "url": "icon.svg",
    "revision": "4b96083fcf7ce4787783bc26089800d3"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "1fcde8372c5c81521c85c6c43f8aac35"
  }, {
    "url": "assets/index-MCZj08Ba.js",
    "revision": null
  }, {
    "url": "assets/index-DD5qSgwf.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "1fcde8372c5c81521c85c6c43f8aac35"
  }, {
    "url": "icon.svg",
    "revision": "4b96083fcf7ce4787783bc26089800d3"
  }, {
    "url": "pwa-192x192.png",
    "revision": "9ae1eec17b28268be48c9f71af65ece3"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e260ecf3f7cf66ae5c061c685a928e2d"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "25c2e47cd78dc8aad8cff40c01bff833"
  }, {
    "url": "manifest.webmanifest",
    "revision": "9158f14b9e6c2f125adc27b655d26250"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
