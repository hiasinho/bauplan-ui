# frozen_string_literal: true

module BauplanUI
  class View
    # Embed an application's Phlex component from a trusted project renderer:
    #
    #   BauplanUI.register :plan_badge, kind: :content, required: {plan: :text} do |n|
    #     render_phlex PlanBadge.new(plan: n[:plan])
    #   end
    #
    # In a Rails view a component with render_in (phlex-rails adds it) gets the
    # host view. Otherwise it renders with context[:rails_view], which is nil
    # standalone. Every call has its own Phlex state, so context set by one
    # component never reaches the next one or this view.
    def render_phlex(component)
      check_phlex_component(component)
      raise ArgumentError, "render_phlex takes no block; pass content to #{component.class}.new" if block_given?

      html = nil
      # A content block that closes over this view writes here, not in the component.
      stray = capture do
        if rails_view
          # Concat writes to the host buffer, outside our Phlex capture. Keep it
          # isolated even when a helper raises partway through rendering.
          output = rails_view.with_output_buffer { html = phlex_markup(component) }
          raise ArgumentError, "component wrote directly to the Rails output buffer" unless output.empty?
        else
          html = phlex_markup(component)
        end
        nil
      end
      unless stray.empty?
        raise ArgumentError, "content for #{component.class} was written to the surrounding view; use the block argument: new { |c| c.span { ... } }"
      end
      raw html
    end

    private def phlex_markup(component)
      return safe(component.call(context: {rails_view: rails_view})) unless rails_view && component.respond_to?(:render_in)

      html = component.render_in(rails_view)
      # A mutated SafeBuffer can lose html_safe? but keep Phlex's marker.
      trusted = html.is_a?(String) ? html.html_safe? : html.is_a?(Phlex::SGML::SafeObject)
      if trusted
        safe(html.to_s)
      else
        raise ArgumentError, "#{component.class}#render_in must return an html_safe String, got #{html.class}"
      end
    end

    private def check_phlex_component(component)
      return if Phlex::HTML === component && !(View === component)

      # Name the class only. An inspected value could expose application data.
      problem = if View === component then "a BauplanUI view; draw its node with nodes([...])"
      elsif Class === component && component <= Phlex::HTML then "the class #{component}; pass an instance"
      else Kernel.instance_method(:class).bind_call(component).to_s
      end
      raise ArgumentError, "render_phlex expects a Phlex::HTML instance, got #{problem}"
    end
  end
end
