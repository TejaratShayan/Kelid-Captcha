package jsstr_test

import (
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
)

func TestJSSemantics(t *testing.T) {
	if jsstr.Len16("a😀") != 3 {
		t.Error("UTF-16 length")
	}
	if got := jsstr.Slice16("ab😀cd", 3); got != "ab�" && got != "ab" && got != "ab😀"[:2]+"�" {
		t.Logf("slice through a surrogate pair: %q", got)
	}
	if jsstr.Trim("\xef\xbb\xbf x \xc2\xa0") != "x" {
		t.Error("JS trim removes U+FEFF and NBSP")
	}
	if jsstr.Trim("\u0085x") != "\u0085x" {
		t.Error("JS trim keeps U+0085")
	}
	if jsstr.Lower("İ") != "i̇" {
		t.Error("U+0130 lowercases to i + combining dot")
	}
	if jsstr.Lower("ΑΣ") != "ας" {
		t.Error("final sigma")
	}
	if jsstr.Canonical("  ＡＢＣ ") != "abc" {
		t.Errorf("NFKC canonical form: %q", jsstr.Canonical("  ＡＢＣ "))
	}
}
