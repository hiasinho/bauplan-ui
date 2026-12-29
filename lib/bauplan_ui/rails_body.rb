# frozen_string_literal: true

module BauplanUI
  # Nodes whose default slot Helper#bauplan_ui can fill from a template block.
  # Containers only: the block's top-level elements become ordinary children.
  # Typed slots (header, actions, trigger, footer) always take nodes.
  RAILS_BODIES = {
    "app_shell" => :main, "dock" => :main, "popover_panel" => :children, "sidebar" => :children, "page" => :main,
    "card" => :children, "dialog" => :children, "sheet" => :children,
    "stack" => :children, "cluster" => :children, "split" => :children, "grid" => :children
  }.freeze

  # The block's HTML never enters the tree. An opaque layout node holds its place
  # through validation and recipes; only this render can exchange it for markup.
  class BodyView < View
    class Placeholder < String
      def initialize
        super("stack")
        freeze
      end

      def to_s = self
      def as_json(*) = BauplanUI.fail_at("$", "cannot serialize a template block")
      alias to_json as_json
    end
    private_constant :Placeholder

    # Normalize the layout and check scope before capture. Renderer-only
    # checks run in render order; capture only when we reach the body slot.
    def self.render(node, scope:, rails_view:, &block)
      unless node.is_a?(Hash) && node.keys.all? { |key| key.respond_to?(:to_sym) }
        BauplanUI.normalize(node) # Raises the ordinary error for a malformed node.
      end
      node = node.transform_keys(&:to_sym)
      BauplanUI.normalize(node) unless node[:ui].is_a?(String) || node[:ui].is_a?(Symbol)
      name = node[:ui].to_s
      slot = RAILS_BODIES.fetch(name) do
        BauplanUI.unknown("$.ui", name, BauplanUI.registry.keys) unless BauplanUI.registry.key?(name)
        BauplanUI.fail_at("$", "#{name} takes no block; only #{RAILS_BODIES.keys[0..-2].join(', ')} and #{RAILS_BODIES.keys.last} do. Pass child nodes instead")
      end
      BauplanUI.fail_at("$.#{slot}", "pass #{slot}: or a block, not both") if node.key?(slot)

      placeholder = Placeholder.new
      tree = BauplanUI.normalize(node.merge(slot => [{ui: placeholder, children: []}]))
      # Dividers are drawn between nodes; captured markup has no such boundaries.
      BauplanUI.fail_at("$.dividers", "cannot separate a block's elements; pass children: or omit dividers") if tree[:dividers]
      view = new(tree, placeholder: placeholder, scope: scope, rails_view: rails_view)
      view.render_body(slot, &block)
    end

    def initialize(node, placeholder:, **options)
      super(node, **options)
      @placeholder = placeholder
    end

    def render_body(slot, &block)
      @body_slot, @body_block = slot, block
      call
    end

    # No wrapper: the block's top-level elements take the slot's own spacing.
    def draw_stack(node)
      return super unless node[:ui].equal?(@placeholder)

      @body ||= rails_view.capture(&@body_block)
      BauplanUI.fail_at("$.#{@body_slot}", "the block rendered no content") if @body.blank?
      # Capture can return a SafeBuffer whose mutation cleared Rails' trust flag.
      raw(safe(ERB::Util.html_escape(@body)))
    end
  end
  private_constant :BodyView
end
