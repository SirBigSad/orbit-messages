//go:build tools

package gm

// Keeps gomobile's bind package in go.mod so the Android build can use it.
import _ "golang.org/x/mobile/bind"
