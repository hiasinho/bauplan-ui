# frozen_string_literal: true
require "strscan"

module BauplanUI
  # Application glyphs are SVG path data, never markup. BauplanUI owns the svg
  # element and its stroke, so they look and scale like the library's icons.
  module Icons
    NAME = /\A[a-z][a-z0-9]*(?:-[a-z0-9]+)*\z/
    ARITY = {"M" => 2, "L" => 2, "H" => 1, "V" => 1, "C" => 6, "S" => 4, "Q" => 4, "T" => 2, "A" => 7, "Z" => 0}.freeze
    COMMAND = /[MmLlHhVvCcSsQqTtAaZz]/
    # A browser stops drawing at "1.", so a dot needs digits after it.
    NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/
    SPACE = /[ \t\r\n\f]*/
    SEPARATOR = /,?[ \t\r\n\f]*/

    class << self
      def deep_freeze(value)
        case value
        when Hash then value.each_value { |item| deep_freeze(item) }
        when Array then value.each { |item| deep_freeze(item) }
        end
        value.freeze
      end

      def name!(name)
        text = name.to_s if name.is_a?(String) || name.is_a?(Symbol)
        return text.dup.freeze if text&.ascii_only? && text.valid_encoding? && NAME.match?(text)
        raise ArgumentError, "use a kebab-case icon name, got #{name.inspect}"
      end

      def path!(path)
        unless path.is_a?(String) && path.valid_encoding? && path.ascii_only?
          raise ArgumentError, "icon path must be a string of SVG path data"
        end
        scan = StringScanner.new(path)
        scan.skip(SPACE)
        malformed(scan, "expected M or m first") unless scan.check(/[Mm]/)
        drawn = false
        until scan.eos?
          command = scan.scan(COMMAND) or malformed(scan, "expected a path command")
          scan.skip(SPACE)
          kind = command.upcase
          count = arguments(scan, kind)
          arity = ARITY.fetch(kind)
          unless arity.zero? || (count.positive? && (count % arity).zero?)
            malformed(scan, "#{command} takes groups of #{arity} numbers")
          end
          # Extra moveto pairs are implicit lines; a lone moveto paints nothing.
          drawn ||= kind != "M" || count > 2
        end
        raise ArgumentError, "icon path draws nothing" unless drawn
        path.dup.freeze
      end

      private

      def arguments(scan, kind)
        return 0 if kind == "Z"
        count = 0
        loop do
          mark = scan.pos
          scan.skip(SEPARATOR) if count.positive?
          position = count % ARITY.fetch(kind)
          # Arc flags are single digits and may run into the next number.
          flag = kind == "A" && (position == 3 || position == 4)
          token = scan.scan(flag ? /[01]/ : NUMBER)
          unless token
            scan.pos = mark
            return count
          end
          malformed(scan, "arc radii cannot be negative") if kind == "A" && position < 2 && token.start_with?("-")
          malformed(scan, "number out of range") unless flag || token.to_f.finite?
          count += 1
          scan.skip(SPACE)
        end
      end

      def malformed(scan, reason)
        raise ArgumentError, "malformed icon path at character #{scan.pos}: #{reason}"
      end
    end
  end

  class << self
    # Built-in and application icons in the shape of ICONS. Every registration
    # publishes a new frozen hash, so a caller's earlier copy never changes.
    def icons = @icons ||= Icons.deep_freeze(ICONS)

    # Register once at boot, like a component. path is the d attribute of a
    # monochrome 24x24 glyph; use further M commands for more subpaths.
    def register_icon(name, path:)
      name = Icons.name!(name)
      raise ArgumentError, "duplicate icon #{name}" if icons.key?(name)
      glyph = [["path", {"d" => Icons.path!(path)}]]
      @icons = icons.merge(name => Icons.deep_freeze(glyph)).freeze
      name
    end
  end
end
