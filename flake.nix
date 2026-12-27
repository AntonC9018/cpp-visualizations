{
  description = "Pinned toolchain for compiler-backed C++ execution visualizations";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forEachSystem = f: nixpkgs.lib.genAttrs systems
        (system: f nixpkgs.legacyPackages.${system});
    in {
      devShells = forEachSystem (pkgs: rec {
        # What CI enters to trace tagged examples. Its lock is part of every trace key.
        visualizations = pkgs.mkShellNoCC {
          packages = [ pkgs.clang pkgs.nodejs_22 ];
          CLANGXX = "${pkgs.clang}/bin/clang++";
        };
        # Native Clang/LLVM C++ headers and libraries for testing wasm/clang-trace-frontend.cpp.
        frontend = pkgs.mkShellNoCC {
          inputsFrom = [ visualizations ];
          inherit (visualizations) CLANGXX;
          CLANG_DEV_DIR = "${pkgs.clang.cc.dev}";
          CLANG_LIB_DIR = "${pkgs.clang.cc.lib}";
          LLVM_DEV_DIR = "${pkgs.llvmPackages.llvm.dev}";
          LLVM_LIB_DIR = "${pkgs.llvmPackages.llvm.lib}";
        };
        # Local player work: the tracer plus the browser used for screenshots.
        default = pkgs.mkShellNoCC {
          inputsFrom = [ visualizations ];
          inherit (visualizations) CLANGXX;
          packages = [ pkgs.chromium ];
          CHROMIUM_EXECUTABLE = "${pkgs.chromium}/bin/chromium";
        };
      });
    };
}
