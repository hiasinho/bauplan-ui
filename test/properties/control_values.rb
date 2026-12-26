# frozen_string_literal: true
require "cgi"

module BauplanUIProperties
  PIECES = ["a", " ", "\n", "\r\n", "\r", "\t", "🎹", "界", "<b>", "&", "&amp;", "</textarea>", "\"", "'"].freeze

  # What a browser holds after parsing: the HTML parser drops one line feed straight after
  # <textarea> and reads CR and CRLF as LF.
  def self.parsed_textarea(html)
    body = html[%r{<textarea\b[^>]*>(.*?)</textarea>}m, 1] or raise Failure, "no textarea in #{html}"
    CGI.unescapeHTML(body.gsub(/\r\n?/, "\n").sub(/\A\n/, ""))
  end

  property :control_values, "a text value survives rendering and HTML parsing unchanged",
    generate: lambda { |draw|
      value = Array.new(draw.int(0, 8)) { draw.pick(PIECES) }.join
      {"value" => value, "wrapped" => draw.bool}
    },
    check: lambda { |input|
      value = input.fetch("value")
      wrap = ->(node) { input["wrapped"] ? {"ui" => "stack", "children" => [node]} : node }
      html = BauplanUI.render(wrap.call({"ui" => "textarea", "label" => "Notes", "value" => value}))
      expected = value.gsub(/\r\n?/, "\n")
      ensure!(parsed_textarea(html) == expected) { "textarea holds #{parsed_textarea(html).inspect}, authored #{value.inspect}" }

      single = value.delete("\r\n")
      %w[input field].each do |ui|
        html = BauplanUI.render(wrap.call({"ui" => ui, "label" => "Title", "value" => single}))
        found = html[/<input\b[^>]*\svalue="([^"]*)"/, 1]
        ensure!(CGI.unescapeHTML(found.to_s) == single) { "#{ui} holds #{found.inspect}, authored #{single.inspect}" }
      end
    }
end
