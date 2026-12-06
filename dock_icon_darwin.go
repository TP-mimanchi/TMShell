//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Cocoa

#import <Cocoa/Cocoa.h>

static void tmshellSetMacAppIcon(const void *bytes, int length) {
	if (bytes == NULL || length <= 0) {
		return;
	}
	NSData *data = [NSData dataWithBytes:bytes length:(NSUInteger)length];
	if (data == nil) {
		return;
	}
	dispatch_async(dispatch_get_main_queue(), ^{
		NSImage *image = [[NSImage alloc] initWithData:data];
		if (image != nil) {
			[[NSApplication sharedApplication] setApplicationIconImage:image];
		}
	});
}
*/
import "C"
import "unsafe"

func setNativeDockIcon(pngBytes []byte) {
	if len(pngBytes) == 0 {
		return
	}
	C.tmshellSetMacAppIcon(unsafe.Pointer(&pngBytes[0]), C.int(len(pngBytes)))
}
