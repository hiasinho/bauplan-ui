class AppearancesController < ApplicationController
  def update
    cookies.permanent[:folio_theme] = {value: params[:theme] == "dark" ? "dark" : "light", same_site: :lax}
    redirect_back_or_to estimates_path, status: :see_other
  end
end
